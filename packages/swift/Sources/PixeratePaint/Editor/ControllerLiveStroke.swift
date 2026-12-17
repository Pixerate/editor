import Foundation
import PixerateCore
import PixerateRaster

/// How many changes `dirtySince` remembers.
private let MAX_DIRTY_LOG = 256

/**
 * A stroke painted from pointer input (`beginStroke` in `paint-editor/controller.ts`): `push` raw
 * pen samples (document pixels) as they arrive, then `end()` (one undo step) or `cancel()`. While
 * it is open the editor draws the layer with the stroke so far.
 */
public final class PaintLiveStroke {
    private weak var controller: PaintEditorController?
    let session: PaintStrokeSession
    public let layerId: String
    /// The document when the stroke began (a wet stroke changes the layer's pixels as it goes).
    private let beforeDoc: PaintDocumentState
    /// A path-mapped effect's preview: the stroke so far painted from the effect rendered along the
    /// path drawn so far (`renderPreview()`), shown instead of `session` once a render has landed.
    private var preview: PaintStrokeSession?
    /// The path render the preview last asked for, and the one it got.
    private var previewKey: String?
    private var previewRendering = false
    private var previewLanded: (key: String, pixels: EffectPaintPixels)?
    /// What the editor shows while the stroke is open.
    var shown: PaintStrokeSession { preview ?? session }
    /// The last view of the stroke so far as pen-up keeps it (`shownSurface`), with the surface it was made from.
    private var kept: (from: TiledSurface, surface: TiledSurface)?

    /// The layer's pixels with the stroke so far, as `end()` keeps them: the ground's deposit rule
    /// (#964), then weathering (#861), so the paint does not change or vanish at pen-up.
    func shownSurface(_ doc: PaintDocumentState) -> TiledSurface {
        let surface = shown.currentSurface()
        let deposit = !isWet && session.thickChannels() == nil ? session.deposit : nil
        let weathering = isWet ? nil : shown.initValues.brush.weathering
        guard deposit != nil || weathering != nil, let under = findLayer(doc.layers, layerId)?.layer, under.isPixel else { return surface }
        if let cached = kept, cached.from === surface { return cached.surface }
        var out = surface
        if let dep = deposit { out = applySurfaceDeposit(dep, under.pixelSurface, out, offset: under.pixelOffset, doc.canvas.width, doc.canvas.height) }
        if let w = weathering { out = applyWeathering(w, under.pixelSurface, out, doc.thick?.get(layerId)).surface }
        kept = (surface, out)
        return out
    }

    /// Painted on the scheme's view of a stroke layer (`viewBase` in TS), and the scheme that view was in.
    private let onView: Bool
    private let viewScheme: String

    init(_ controller: PaintEditorController, _ session: PaintStrokeSession, before: PaintDocumentState, onView: Bool = false, viewScheme: String = "light") {
        self.controller = controller
        self.session = session
        layerId = session.layerId
        beforeDoc = before
        self.onView = onView
        self.viewScheme = viewScheme
    }

    /// Whether the stroke paints wet media (its layer shows the wet simulation as it goes).
    public var isWet: Bool { session.initValues.wet != nil }

    /// Whether samples can still be pushed.
    public var open: Bool { session.open && controller?.liveStroke === self }
    /// The raw samples so far (after perspective and stencil snapping).
    public var points: [PenPoint] { session.points }
    /// The brush and colour the stroke paints with.
    public var brush: PaintBrush { session.initValues.brush }
    public var color: String { session.initValues.colorHex }
    /// The live vortex guide (`vortexGuideSegments`) for the samples so far, with every symmetry copy.
    public var vortexGuides: [(from: Point2, to: Point2, kind: String)] {
        vortexGuideSegments(session.points, session.initValues.brush, session.initValues.copies)
    }

    /// The live water-ripple guide (`rippleGuideSegments`) for the samples so far, with every symmetry copy.
    public var rippleGuides: [(from: Point2, to: Point2, kind: String)] {
        rippleGuideSegments(session.points, session.initValues.brush, session.initValues.copies)
    }

    /// Adds pen samples and redraws the layer with them.
    public func push(_ points: [PenPoint]) {
        guard open, !points.isEmpty else { return }
        // A push that fails part way may have painted anywhere it reached.
        let had = session.points.count
        let rects = try? session.push(points)
        if let preview { _ = try? preview.push(Array(session.points[had...])) }
        if isWet {
            // The wet layer's display is the layer's pixels: show it (not an undo step).
            let beforeVersion = controller?.version
            controller?.wet.syncDisplaysGpu()
            if controller?.version == beforeVersion {
                controller?.emit(rects)
            }
        } else {
            // Only where the dabs landed changed.
            controller?.emit(rects)
        }
    }

    /// The paint `end()` paints the stroke again with: a path-mapped effect's whole path isn't
    /// known until now, so the live stroke was a preview (`renderPreview()`). Nil when it already
    /// painted with its path.
    private var pathPaint: PaintEffectPaint? {
        guard let c = controller, !isWet, let e = session.initValues.effect?.source, e.map?.by == "path", !session.points.isEmpty else { return nil }
        let p = c.strokeEffectWithPath(e, session.points)
        return p.key == e.key ? nil : p
    }

    /// Whether `renderPath()` has to be awaited before `end()`: the stroke's path render isn't there,
    /// and its renderer can't draw it synchronously.
    public var needsPathRender: Bool {
        guard let c = controller, let p = pathPaint else { return false }
        if previewLanded?.key == p.key { return false }
        return (c.effectPaintImage(p) ?? c.renderEffectPaintSync(p)) == nil
    }

    /// Renders the stroke's path so `end()` can paint with it. The stroke stays open until then.
    public func renderPath() async throws {
        guard let c = controller, let p = pathPaint else { return }
        if let landed = previewLanded, landed.key == p.key {
            c.cacheEffectPaintImage(p, landed.pixels)
            return
        }
        try await c.prepareEffectPaints([p])
    }

    /// Whether the effect shown while drawing is behind the path drawn so far (a path-mapped effect,
    /// `map: { by: 'path' }`): `renderPreview()` brings it up to date. False while one renders.
    public var needsPathPreview: Bool {
        guard open, !previewRendering, let p = pathPaint else { return false }
        return p.key != previewKey
    }

    /**
     * Renders the effect along the path drawn so far and paints the stroke again with it, so the
     * effect follows the pen while it draws (`previewPathStroke` in `controller.ts`). One at a time:
     * call it again when it returns while `needsPathPreview`. A failed render leaves the preview as
     * it was; `renderPath()` (or `end()`) reports it.
     */
    public func renderPreview() async {
        guard needsPathPreview, let c = controller, let p = pathPaint, let source = session.initValues.effect?.source else { return }
        let key = p.key
        previewKey = key
        previewRendering = true
        defer { previewRendering = false }
        let pixels: EffectPaintPixels
        if let have = c.effectPaintImage(p) { pixels = have } else {
            guard let made = try? await c.renderEffectPaintPixels(p) else { return }
            pixels = made
        }
        previewLanded = (key, pixels)
        guard open else { return }
        var reInit = session.initValues
        reInit.effect = (source, pixels)
        // The samples are snapped already.
        reInit.inputFilter = nil
        guard let re = try? PaintStrokeSession(reInit) else { return }
        re.maskStencils = session.maskStencils
        let rects = (try? re.push(session.points)) ?? []
        let was = shown.bounds
        preview = re
        c.emit(was.map { rects + [$0] } ?? rects)
    }

    /// Ends the stroke: one undo step (none when no pixel changed). Throws, leaving the stroke open,
    /// when `needsPathRender`.
    @discardableResult
    public func end() throws -> PaintStrokeResult {
        guard let c = controller, c.liveStroke === self else { throw PaintEditorError("This stroke has already ended.") }
        var pathEffect: (source: PaintEffectPaint, pixels: EffectPaintPixels)?
        if let p = pathPaint {
            if let landed = previewLanded, landed.key == p.key { c.cacheEffectPaintImage(p, landed.pixels) }
            guard let pixels = c.effectPaintImage(p) ?? c.renderEffectPaintSync(p) else {
                throw PaintEditorError("The effect paint \"\(p.effect)\" is not rendered along this stroke; await renderPath() before ending it.")
            }
            pathEffect = (p, pixels)
        }
        c.liveStroke = nil
        let current = c.doc
        let before = isWet || c.tempLayerTargets[layerId] != nil ? beforeDoc : current
        let run: (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush)
        var finalSession = session
        do {
            if let pathEffect {
                var reInit = session.initValues
                reInit.effect = pathEffect
                reInit.inputFilter = nil
                let re = try PaintStrokeSession(reInit)
                re.maskStencils = session.maskStencils
                _ = try re.push(session.points)
                finalSession = re
            }
            run = try c.endStroke(current, finalSession)
        } catch {
            c.wetOp = nil
            c.wet.driver = nil
            c.emit()
            throw error
        }
        if let load = run.result.mixerLoad { c.keepLoad(run.brush, load) }
        var result = run.result
        if run.brush.marbling != nil, let ended = c.endedMarblingStroke {
            c.endedMarblingStroke = nil
            result.marbling = try c.finishMarblingStroke(run.brush, ended.layerId, ended.color, ended.points)
            return result
        }
        if run.doc !== current || c.wetOp != nil {
            var next = c.withWetEvents(run.doc)
            // Painted on the scheme's view of a stroke layer, or in a dual colour's dark side: the document draws it in its own colours.
            if let l = c.getLayer(layerId), l.isPixel, let list = next.liveStrokes?.get(l.id), let sid = run.result.strokeId, let stroke = list.last(where: { $0.id == sid }),
               onView || stroke.color != finalSession.initValues.colorHex {
                do {
                    let canonical = try c.withLiveStrokes(next.with { $0.layers = mapLayer(next.layers, l.id) { _ in l } }, l, list, record: false)
                    if let drawn = findLayer(canonical.layers, l.id)?.layer, let surface = finalSession.surfaceAfter {
                        // What was painted is the view in the scheme it was painted in.
                        c.schemeViews[l.id] = SchemeView(scheme: viewScheme, list: list.map(\.key), base: drawn.pixelSurface, surface: surface)
                    }
                    next = canonical
                } catch {
                    c.emit()
                    throw error
                }
            }
            let echoed = c.withEchoSchedule(next, run.result.strokeId.map { [$0] } ?? [])
            if !echoed.scheduled.isEmpty { result.echoes = echoed.scheduled }
            c.commit(run.brush.engine == "portal" ? "Portal" : "\(run.brush.name) stroke", echoed.doc, before: before)
            // Shy paint this stroke came near moved in the same step: say so, as paintStroke does.
            if !c.lastShyMoves.isEmpty { result.shyMoves = c.lastShyMoves }
            c.queueVortexAnimation(after: run.result)
            c.startPendingRippleAnimation(after: run.result)
            c.queueGradientCycleAnimation(after: run.result)
            c.queueFilmSettleAnimation(after: run.result)
            c.startPendingBlastAnimation(run.result.bounds)
            if let sid = run.result.strokeId, let stroke = c.doc.strokes.last(where: { $0.id == sid }) {
                c.recordMutationStroke(stroke, run.result.bounds)
            }
        } else {
            c.emit()
        }
        return result
    }

    /// Drops the stroke: the layer goes back to how it was and nothing is recorded.
    public func cancel() {
        guard let c = controller, c.liveStroke === self else { return }
        c.liveStroke = nil
        if isWet {
            // Put the wet paint back as it was before the stroke.
            c.wet.driver = nil
            let snap = c.wetOp?.before
            c.wetOp = nil
            c.pendingWetEvents = []
            try? c.wet.restore(snap)
            c.doc = c.doc.with { $0.layers = beforeDoc.layers }
            c.wet.syncDisplays()
        } else if c.tempLayerTargets[layerId] != nil {
            c.doc = c.doc.with { $0.layers = beforeDoc.layers }
        }
        c.emit()
    }
}

extension PaintEditorController {
    // MARK: - State and events

    /**
     * Calls `listener` after every change to the editor: the document, history, brush, colours,
     * view, guides and live strokes (each sample pushed). Not called while a `group` runs (once
     * at its end) or while `previewPaint` paints. Returns the handle that stops it.
     */
    public func subscribe(_ listener: @escaping () -> Void) -> Cancellable {
        let id = UUID()
        listeners[id] = listener
        return Cancellable { [weak self] in self?.listeners[id] = nil }
    }

    /**
     * Calls `listener` when the document is replaced (`newCanvas`, `loadJSON`), after the new document is in place, so a mounted canvas can run
     * `catchUpCultures` (`onDocumentReplaced` in `controller.ts`). Returns the handle that stops it.
     */
    public func onDocumentReplaced(_ listener: @escaping () -> Void) -> Cancellable {
        let id = UUID()
        documentListeners[id] = listener
        return Cancellable { [weak self] in self?.documentListeners[id] = nil }
    }

    func notifyDocumentReplaced() {
        for l in Array(documentListeners.values) { l() }
    }

    /// `dirty`: where the rendered canvas changed (document pixels), or nil for anywhere.
    func emit(_ dirty: [RasterRect]? = nil) {
        syncSurfaceTilt()
        syncGravityWells()
        // A live group (`groupLive`) is shown as it is painted; a `group` once, at its end.
        if previewing || (grouping != nil && liveGroup == nil) { return }
        if emitHold > 0 {
            emitHeld = true
            return
        }
        version += 1
        var mergedDirty = dirty
        // Sculpted paint and local lights cast shadows/light beyond changed pixels.
        if let dirty, !dirty.isEmpty {
            let hasLocalLights = (lighting.point != nil && (lighting.point?.intensity ?? 0) > 0) || (lighting.emissiveCast ?? 0) > 0
            let hasLiveLightPaint = (liveStroke?.open == true && liveStroke!.shown.initValues.brush.light.amount > 0) || !(doc.light?.isEmpty ?? true)
            let emissiveReach = ((lighting.emissiveCast ?? 0) > 0 && hasLiveLightPaint) ? 512 : 0
            let r = Swift.max(emissiveReach, Swift.max(hasLocalLights ? LOCAL_SHADOW_REACH : 0, sculptPresent() ? SCULPT_LIGHT_REACH : 0))
            if r > 0 {
                mergedDirty = dirty.map { RasterRect(x: $0.x - r, y: $0.y - r, width: $0.width + 2 * r, height: $0.height + 2 * r) }
            }
        }
        if let dirty, !dirty.isEmpty, let thick = doc.thick {
            var extra: [RasterRect] = []
            for (id, tc) in thick {
                guard let rb = tc.reflection?.bounds, let l = findLayer(doc.layers, id)?.layer, l.visible else { continue }
                extra.append(RasterRect(x: rb.x + l.pixelOffset.x, y: rb.y + l.pixelOffset.y, width: rb.width, height: rb.height))
            }
            if !extra.isEmpty { mergedDirty = (mergedDirty ?? dirty) + extra }
        }
        dirtyLog.append((version, mergedDirty))
        if dirtyLog.count > MAX_DIRTY_LOG { dirtyLog.removeFirst(dirtyLog.count - MAX_DIRTY_LOG) }
        for l in Array(listeners.values) { l() }
        syncSchemeReplay()
    }

    /// Whether any layer, or the stroke in progress, has sculpted paint (see `SCULPT_LIGHT_REACH`).
    func sculptPresent() -> Bool {
        if let l = liveStroke, l.open, l.shown.initValues.brush.impasto.sculpt > 0 { return true }
        for (_, tc) in doc.thick ?? OrderedMap() where !(tc.sculpt?.tiles.isEmpty ?? true) { return true }
        return false
    }

    /**
     * Where the canvas changed after `version` (`takeDirty` in `controller.ts`, kept per view):
     * the rectangles of the changes since, or nil when one of them may have changed anything, is
     * no longer in the log, or nothing was emitted since.
     */
    func dirtySince(_ since: Int) -> [RasterRect]? {
        if since >= version { return nil }
        guard let first = dirtyLog.first, first.version <= since + 1 else { return nil }
        var out: [RasterRect] = []
        for entry in dirtyLog where entry.version > since {
            guard let rects = entry.rects else { return nil }
            out += rects
        }
        return out
    }

    // MARK: - Live strokes

    /// The stroke being painted from pointer input, or nil.
    public var activeStroke: PaintLiveStroke? { liveStroke }

    /// Why the editor can't start something now (a stroke is open), or nil.
    public func busyReason() -> String? {
        if liveStroke != nil { return "A stroke is in progress; end or cancel it first." }
        if let g = liveGroup, g.inside == 0 { return "\"\(g.label)\" is still being painted; wait for it to finish first." }
        return nil
    }

    /**
     * Starts a live stroke for pointer input. Snaps to the perspective guide unless
     * `snapToPerspective` is false; `start` (where the pen went down) picks the colour from the
     * tracing image when it samples colours.
     */
    public func beginStroke(_ initIn: PaintStrokeInit = PaintStrokeInit()) throws -> PaintLiveStroke {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before starting another.") }
        try requireNoLiveGroup("painting")
        flushCulturePreview()
        var i = initIn
        if i.snapToPerspective == nil { i.snapToPerspective = true }
        let before = doc
        clearBlastAnimation()
        clearRippleAnimation()
        // On a stroke layer shown in the scheme, the stroke paints on what the viewer sees.
        let targetLayer = (i.layerId ?? doc.activeLayerId).flatMap { findLayer(doc.layers, $0)?.layer }
        let targetStrokes = targetLayer.flatMap { $0.isPixel ? doc.liveStrokes?.get($0.id) : nil }
        var viewBase: TiledSurface? = nil
        if let targetLayer, let targetStrokes { viewBase = schemeSurface(targetLayer, targetStrokes) }
        let viewScheme = colorScheme
        let session: PaintStrokeSession
        do {
            try requireElasticLayer(doc, i)
            try requireMarblingLayer(doc, i)
            if let viewBase, let targetLayer {
                let d = doc
                session = try sessionFor(d.with { $0.layers = mapLayer(d.layers, targetLayer.id) { $0.withSurface(viewBase) } }, i)
            } else {
                session = try sessionFor(doc, i)
            }
        } catch {
            wetOp = nil
            throw error
        }
        let stroke = PaintLiveStroke(self, session, before: before, onView: viewBase != nil, viewScheme: viewScheme)
        liveStroke = stroke
        emit()
        return stroke
    }

    // MARK: - Drawing

    /**
     * Composites the canvas (paper, layers, light and the live stroke) tile by tile with the
     * editor's view compositor (or `compositor`: one per view, since "changed" is relative to the
     * compositor's last call), for a canvas view: `onTile` gets each tile's TILE × TILE RGBA
     * (straight alpha) and whether it changed since the last call.
     */
    public func compositeTiles(using compositor: RasterCompositor<ViewLayer, BasicRasterSources>? = nil, rect only: RasterRect? = nil, _ onTile: (_ tx: Int, _ ty: Int, _ data: [UInt8], _ changed: Bool) -> Void) {
        // `only`: just the tiles there (the part of the canvas in view, #515); the others stay as the compositor last left them.
        let rect = only ?? RasterRect(x: 0, y: 0, width: doc.canvas.width, height: doc.canvas.height)
        let c = compositor ?? viewCompositor
        let id = ObjectIdentifier(c)
        // Changed tiles recomposite only where the canvas changed since this compositor's last call.
        var dirty = compositedVersions[id].flatMap(dirtySince)
        compositedVersions[id] = version
        let layers = renderLayers(view: true)
        // Emitted light reaches far past any dirty rect (and re-clusters every emitter), so when the
        // emitters change every tile is recomposited rather than leaving a lighting seam (`controller.ts`).
        if compositedEmitters[id] != viewEmittersKey {
            compositedEmitters[id] = viewEmittersKey
            dirty = nil
        }
        c.compositeTiles(layers, rect, sources(), onTile, CompositeCallOptions(checkpointLayerId: hasActiveBlastAnimation ? nil : (liveStroke?.layerId ?? doc.activeLayerId), dirty: dirty.map { $0.map(DirtyRect.init) }))
    }

    /// Where a stroke of a stroke layer painted (document pixels), for drawing its pick box; nil when unknown.
    public func liveStrokeArea(_ id: String) -> RasterRect? {
        guard let s = editableStroke(id) else { return nil }
        return strokeArea(s)
    }

    // MARK: - Brushes

    /// The library's brushes as the engine paints them (`state.brushes`), in library order.
    public var brushes: [PaintBrush] { brushEntries.map(\.brush) }

    /**
     * Whether this port paints with `brush`: every engine (dab, eraser, Mixer Brush, blender,
     * smudge, wet, impasto, particle, bristle, sticker, antimatter, scraper, vortex), stamp tips
     * included, and library stickers when the sticker library (`setStickersProvider`) has them and
     * their art has not failed to load (`prepareStickers` loads it). A brush picker leaves the rest out.
     */
    public func canPaint(_ brush: PaintBrush) -> Bool {
        guard ["dab", "eraser", "mixer", "blender", "smudge", "wet", "impasto", "particle", "bristle", "sticker", "antimatter", "scraper", "vortex", "ripple", "portal"].contains(brush.engine) else { return false }
        let provider = stickers.provider
        return brushStickerRefs(brush).allSatisfy { ref in
            guard let id = try? stickerIdFor(provider, ref), (try? provider.describe(id)) != nil else { return false }
            return stickerArt.status(ref, stickerArt.variantFor(ref, dark: colorScheme == "dark")).status != "failed"
        }
    }

    // MARK: - Colour

    /// Swaps the paint and second colours (`swapColors`).
    public func swapColors() {
        let c = color
        color = secondaryColor
        secondaryColor = c
    }
}
