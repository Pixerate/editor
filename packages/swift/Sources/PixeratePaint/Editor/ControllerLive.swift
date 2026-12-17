import Foundation
import PixerateCore
import PixerateRaster

/**
 * Live stroke layers (`paint-editor/live-strokes.ts` and the controller's live stroke section): a
 * paint layer whose pixels are always drawn from its recorded strokes, so a stroke's brush,
 * colour, paint, seed and points can be changed after it is painted.
 */

/// Why a brush can't paint on a live stroke layer, or nil when it can.
func liveStrokeRefusal(_ brush: PaintBrush) -> String? {
    switch brush.engine {
    case "wet": return "The \(brush.name) brush paints wet media, which a stroke layer can't redraw (the paint depends on the simulation's history); paint it on a pixel layer (add_layer)."
    case "impasto": return "The \(brush.name) brush paints thick paint with relief, which a stroke layer doesn't keep; paint it on a pixel layer (add_layer)."
    case "sticker": return "The \(brush.name) brush sprays stickers, which are their own objects; spray them on an empty pixel layer (add_layer)."
    case "antimatter": return "The \(brush.name) brush detonates across every visible layer, which a stroke layer can't redraw; paint it on a pixel layer (add_layer)."
    case "scraper": return "The \(brush.name) brush scrapes down through pixel layers, so it can't paint on a stroke layer; rasterize the layer first (rasterize_stroke_layer) or scrape on a pixel layer."
    case "blender", "smudge", "vortex", "ripple": return "The \(brush.name) brush moves the paint under it, so it can't be redrawn on its own; rasterize the layer first (rasterize_stroke_layer) or blend on a pixel layer."
    default: break
    }
    if brush.mutation != nil { return "The \(brush.name) brush paints mutation strokes (which fade when an agent reads them), so it can't paint on a stroke layer; paint on a pixel layer (add_layer), or set mutation to null (set_brush)." }
    if brush.fluorescence.amount > 0 { return "The \(brush.name) brush paints UV-fluorescent ink, which a stroke layer doesn't redraw yet; paint it on a pixel layer (add_layer), or set fluorescence.amount to 0 (set_brush)." }
    if brush.thermochromic.hotColor != nil { return "The \(brush.name) brush paints thermochromic ink, which a stroke layer doesn't redraw yet; paint it on a pixel layer (add_layer), or remove thermochromic (set_brush)." }
    if brush.photochromic != nil || brush.hydrochromic != nil {
        let ink = brush.photochromic != nil ? "photochromic" : "hydrochromic"
        return "The \(brush.name) brush lays \(ink) ink, which a stroke layer doesn't redraw yet; paint it on a pixel layer (add_layer), or remove \(ink) (set_brush)."
    }
    if brush.marbling != nil { return "The \(brush.name) brush marbles a bath, which a stroke layer can't hold; start a bath on a pixel layer (start_marbling)." }
    if brush.phosphor != nil { return "The \(brush.name) brush lays glow-in-the-dark paint, which a stroke layer doesn't redraw yet; paint it on a pixel layer (add_layer), or remove phosphor (set_brush)." }
    if brush.ferro.amount > 0 { return "The \(brush.name) brush lays liquid ferrofluid, which a stroke layer doesn't redraw; paint ferrofluid on a pixel layer (add_layer), or set ferro.amount to 0 (set_brush)." }
    if brush.weathering != nil { return "The \(brush.name) brush lays weathering paint, which takes the relief of the paint under it, so a stroke layer can't redraw it; paint it on a pixel layer (add_layer), or remove weathering (set_brush)." }
    if brush.culture != nil { return "The \(brush.name) brush seeds a living mycelial culture (which grows into the layer's pixels), so it can't paint on a stroke layer; paint on a pixel layer (add_layer), or set culture to null (set_brush)." }
    if brush.behavior.pickup > 0 { return "The \(brush.name) brush picks up the paint under it (pickup \(jsText(brush.behavior.pickup))), so it can't be redrawn on its own; set behavior.pickup to 0 (set_brush) or paint on a pixel layer." }
    return nil
}

/// Where a stroke layer must redraw a stroke: the area it painted, or for an eraser or a stroke
/// with a light twin, everywhere its marks (and its twin's) reached, since an eraser that found
/// nothing to erase still erases what is later put under it.
func redrawArea(_ s: PaintStrokeSession) -> RasterRect? {
    if s.initValues.brush.engine != "eraser" && !s.hasLightTwin { return s.result?.bounds }
    return s.reach() ?? s.result?.bounds
}

/// A stroke's extent in document pixels: its points and symmetry copies, padded by the brush.
func liveStrokeBounds(_ stroke: RecordedStroke) -> RasterRect {
    var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
    // The pen's path, its symmetry copies, and its portal exits (#1011) from where each opened.
    let parts: [(Affine?, Int)] = [(nil, 0)] + (stroke.copies ?? []).map { ($0, 0) } + (stroke.portalExits ?? []).map { ($0.map, $0.from) }
    for (m, from) in parts {
        for p in stroke.points[Swift.min(from, stroke.points.count)...] {
            let q: (x: Double, y: Double) = m.map { applyAffine($0, p.x, p.y) } ?? (p.x, p.y)
            x0 = Swift.min(x0, q.x)
            y0 = Swift.min(y0, q.y)
            x1 = Swift.max(x1, q.x)
            y1 = Swift.max(y1, q.y)
        }
    }
    let particle = stroke.brush.engine == "particle" ? stroke.brush.particle : nil
    let wave = particle.map { Swift.max($0["waveAmplitude"]?.numberValue ?? 0, $0["kind"] == "fuzzy" ? 0.12 : 0) } ?? 0
    let pad = stroke.brush.tip.size * (particle != nil ? 2 + wave : 1) + 2
    return RasterRect(x: Int(JS.floor(x0 - pad)), y: Int(JS.floor(y0 - pad)), width: Int(JS.ceil(x1 - x0 + 2 * pad)), height: Int(JS.ceil(y1 - y0 + 2 * pad)))
}

extension PaintEditorController {
    private func pixelLayer(_ layerId: String?, _ what: String) throws -> PaintLayer {
        guard let id = layerId ?? doc.activeLayerId else { throw PaintEditorError("There is no active layer to \(what); pass layerId (list_layers).") }
        guard let l = getLayer(id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        if !l.isPixel { throw PaintEditorError("Layer \"\(l.name)\" is a group; \(what) a pixel layer inside it.") }
        return l
    }

    private func liveStrokeLayer(_ layerId: String?, _ what: String, tails: Bool = false) throws -> (layer: PaintLayer, strokes: [RecordedStroke]) {
        let l = try pixelLayer(layerId, what)
        if let strokes = doc.liveStrokes?.get(l.id) { return (l, strokes) }
        // A pixel layer's strokes since it was last flattened (#902).
        if tails { return (l, validTail(doc, l.id).map { tailStrokes(doc, $0) } ?? []) }
        throw PaintEditorError("Layer \"\(l.name)\" is not a stroke layer; add one with add_layer {type: \"strokes\"} (or convert_to_stroke_layer on an empty layer), then paint on it.")
    }

    /// Makes an empty pixel layer a live stroke layer (one undo step).
    public func convertToLiveStrokes(_ layerId: String?) throws -> PaintLayerInfo {
        let l = try paintTarget(layerId, "convert")
        if doc.liveStrokes?.get(l.id) != nil { return describeLayer(l) }
        if doc.stickers?.get(l.id)?.isEmpty == false { throw PaintEditorError("Layer \"\(l.name)\" is a sticker layer; add a stroke layer instead (add_layer {type: \"strokes\"}).") }
        if contentBounds(l.pixelSurface) != nil { throw PaintEditorError("Layer \"\(l.name)\" already has paint, which isn't kept as strokes; convert an empty layer or add a stroke layer (add_layer {type: \"strokes\"}).") }
        commit("Convert to stroke layer", doc.with { d in
            var live = d.liveStrokes ?? OrderedMap()
            live.set(l.id, [])
            d.liveStrokes = live
        })
        return describeLayer(getLayer(l.id)!)
    }

    /// The layer holding an editable stroke (a stroke layer, or a pixel layer's tail), and where.
    func findLiveStroke(_ id: String) throws -> (layer: PaintLayer, strokes: [RecordedStroke], index: Int, tail: StrokeTail?) {
        for (layerId, strokes) in doc.liveStrokes ?? OrderedMap() {
            if let index = strokes.firstIndex(where: { $0.id == id }), let layer = getLayer(layerId), layer.isPixel { return (layer, strokes, index, nil) }
        }
        let logged = doc.strokes.first { $0.id == id }
        if let logged, let tail = validTail(doc, logged.layerId) {
            let strokes = tailStrokes(doc, tail)
            if let index = strokes.firstIndex(where: { $0.id == id }), let layer = getLayer(logged.layerId), layer.isPixel { return (layer, strokes, index, tail) }
        }
        throw PaintEditorError(logged != nil
            ? "Stroke \"\(id)\" can't be edited: \(BAKED_STROKE_REASON) Call list_strokes {live: true} for the ids of editable strokes, or replay it (replay_strokes) to paint an editable copy."
            : "Unknown stroke \"\(id)\". Call list_strokes {live: true} for the ids of editable strokes.")
    }

    /// Changes a live stroke's brush, colour, paint or seed, and redraws its layer (one undo step).
    /// `dualColor` (instead of `color`) gives the stroke a light / dark pair: the document draws its light side, the view the scheme's.
    public func updateStroke(_ id: String, brushId: String?, brushChanges: JSONObject?, color: String?, paint: JSONValue?, seed: Double?, dualColor: PaintDualColor? = nil) throws -> (stroke: RecordedStroke, bounds: RasterRect) {
        let (layer, strokes, index, _) = try findLiveStroke(id)
        let was = strokes[index]
        var brush = was.brush
        if let brushId {
            let b = try requireEntry(brushId).brush
            brush = normalizePaintBrush(["tip": .object(b.tip.json.objectValue!.merging(["size": .number(was.brush.tip.size)]))], b)
        }
        if let changes = brushChanges {
            var raw = changes
            raw["id"] = .string(brush.id)
            brush = normalizePaintBrush(raw, brush)
        }
        if let why = liveStrokeRefusal(brush) { throw PaintEditorError(why) }
        var next = was
        next.key = newStrokeKey()
        brush.builtin = nil
        next.brush = brush
        if let seed {
            if !(seed.rounded() == seed && seed >= 0) { throw PaintEditorError("seed \(jsText(seed)) must be a whole number of 0 or more.") }
            next.seed = Int(seed)
        }
        if let dualColor {
            guard let dual = dualHex(dualColor.json) else { throw PaintEditorError("color \(dualColor.json.stringified()) is not a colour; use #rrggbb, or { light, dark } with a colour each.") }
            next.color = dual.light
            next.dualColor = dual
            next.paint = nil
            next.effect = nil
        } else if let color {
            next.color = try parseColor(.string(color))
            next.dualColor = nil
            next.paint = nil
            next.effect = nil
        }
        if let paint {
            if paint == .null {
                next.paint = nil
                next.effect = nil
            } else if isPaintEffectPaint(paint) {
                guard var e = readPaintEffectPaint(paint) else { throw PaintEditorError("The effect \"\(paint.objectValue?["effect"]?.stringValue ?? "")\" is not rendered yet; render it first (prepareEffectPaints; the update_stroke tool does this).") }
                e = strokeEffectWithPath(e, next.points)
                guard (effectPaintImage(e) ?? renderEffectPaintSync(e)) != nil else { throw PaintEditorError("The effect \"\(paint.objectValue?["effect"]?.stringValue ?? "")\" is not rendered yet; render it first (prepareEffectPaints; the update_stroke tool does this).") }
                next.paint = nil
                next.effect = e
            } else {
                next.effect = nil
                switch try readStrokePaintPublic(paint) {
                case .color(let c):
                    next.color = c
                    next.dualColor = nil
                    next.paint = nil
                case .gradient(let g): next.paint = g
                }
            }
        }
        // A Mixer Brush replays from its load: give it one that follows the stroke's own colour.
        let load = brushLoadForStroke(brush, EMPTY_MIXER_LOAD, hexToRgb8(next.color).map { Double($0) / 255 })
        next.load = load.reservoir != nil || load.pickup != nil ? load : nil
        let list = strokes.enumerated().map { $0.offset == index ? next : $0.element }
        let area0 = strokeArea(was)
        commit("Edit stroke", try withEditedStrokes(doc, layer, list))
        return (next, unionRectOpt(area0, strokeArea(next)) ?? RasterRect(x: 0, y: 0, width: 0, height: 0))
    }

    /// Replaces a live stroke's points, or moves, scales, rotates or flips them, and redraws its layer.
    public func editStrokePoints(_ id: String, points: [PenPoint]?, transform: JSONObject?) throws -> (stroke: RecordedStroke, bounds: RasterRect) {
        if (points == nil) == (transform == nil) { throw PaintEditorError("Pass either points (the new pen samples) or transform (dx, dy, scale, rotate, flipX), not both.") }
        let (layer, strokes, index, _) = try findLiveStroke(id)
        let was = strokes[index]
        var next: RecordedStroke
        if let points {
            next = was
            next.key = newStrokeKey()
            next.points = try checkPoints(points)
            if let e = was.effect, e.map?.by == "path" {
                next.effect = strokeEffectWithPath(e, next.points)
            }
        } else {
            let t = transform!
            if let s = t["scale"]?.numberValue, !(s > 0 && s <= 20) { throw PaintEditorError("scale \(jsText(s)) is out of range; use above 0 up to 20.") }
            let b = strokeBounds(was.points)
            let o = t["origin"]?.objectValue
            let v = ReplayOptions(strokeIds: [], dx: t["dx"]?.numberValue, dy: t["dy"]?.numberValue, scale: t["scale"]?.numberValue, rotate: t["rotate"]?.numberValue, flipX: t["flipX"]?.boolValue)
            let m = variationAffine(v, o.map { ($0["x"]?.numberValue ?? 0, $0["y"]?.numberValue ?? 0) } ?? (b.x + b.width / 2, b.y + b.height / 2))
            next = varyStroke(was, m)
            next.stencils = was.stencils
        }
        let list = strokes.enumerated().map { $0.offset == index ? next : $0.element }
        let area0 = strokeArea(was)
        commit("Edit stroke points", try withEditedStrokes(doc, layer, list))
        return (next, unionRectOpt(area0, strokeArea(next)) ?? RasterRect(x: 0, y: 0, width: 0, height: 0))
    }

    /// Deletes live strokes (one undo step).
    public func removeStrokes(_ ids: [String]) throws -> JSONObject {
        if ids.isEmpty { throw PaintEditorError("Pass at least one stroke id (list_strokes {live: true}).") }
        let found = try ids.map { try findLiveStroke($0) }
        var d = doc
        var bounds: RasterRect? = nil
        var layers: [(String, PaintLayer)] = []
        for f in found where !layers.contains(where: { $0.0 == f.layer.id }) { layers.append((f.layer.id, f.layer)) }
        for (layerId, layer) in layers {
            let tail = found.first { $0.layer.id == layerId }!.tail
            let held = tail.map { validTail(d, layerId) ?? $0 }
            let current = held.map { tailStrokes(d, $0) } ?? d.liveStrokes?.get(layerId) ?? []
            for x in current where ids.contains(x.id) { bounds = unionRectOpt(bounds, strokeArea(x)) }
            let kept = current.filter { !ids.contains($0.id) }
            d = try held.map { try withTailStrokes(d, layer, $0, kept) } ?? withLiveStrokes(d, layer, kept)
        }
        commit(ids.count == 1 ? "Remove stroke" : "Remove strokes", d)
        return ["removed": .array(ids.map { .string($0) }), "bounds": rectJSON(bounds)]
    }

    /// Moves a live stroke to `index` in its layer (0 = bottom) and redraws (one undo step).
    public func reorderStroke(_ id: String, _ index: Int) throws -> [String] {
        let (layer, strokes, from, _) = try findLiveStroke(id)
        if index < 0 || index >= strokes.count { throw PaintEditorError("index \(index) is out of range; the layer has \(strokes.count) strokes, so use 0..\(strokes.count - 1) (0 = bottom).") }
        var list = strokes
        let moved = list.remove(at: from)
        list.insert(moved, at: index)
        if from != index { commit("Reorder stroke", try withEditedStrokes(doc, layer, list)) }
        return list.map(\.id)
    }

    /// Turns a stroke layer into a plain pixel layer with the same pixels (one undo step).
    public func rasterizeLiveStrokes(_ layerId: String?) throws -> PaintLayerInfo {
        let (layer, _) = try liveStrokeLayer(layerId, "rasterize")
        commit("Rasterize stroke layer", withPaintEvent(doc.with { d in
            var live = d.liveStrokes!
            _ = live.delete(layer.id)
            d.liveStrokes = live.isEmpty ? nil : live
        }, kind: "live-strokes", layerId: layer.id, data: ["rasterized": true]))
        return describeLayer(getLayer(layer.id)!)
    }

    /// The top-most stroke of a stroke layer that painted the pixel at (x, y), or nil.
    public func liveStrokeAt(_ layerId: String?, _ x: Double, _ y: Double) throws -> RecordedStroke? {
        let (layer, strokes) = try liveStrokeLayer(layerId, "pick a stroke on", tails: true)
        let plain = layer.copy(visible: true, locks: .some(nil)).withSurface(layer.pixelSurface, offset: LayerOffset(x: 0, y: 0))
        let base = doc.with { $0.liveStrokes = nil }
        let px = Int(JS.floor(x)), py = Int(JS.floor(y))
        for i in stride(from: strokes.count - 1, through: 0, by: -1) {
            guard let area = strokeArea(strokes[i]), px >= area.x, py >= area.y, px < area.x + area.width, py < area.y + area.height else { continue }
            let drawn = try drawLiveStroke(base, plain, emptySurface(4), strokes[i]).surface
            if readPixel(drawn, px, py)[3] > 24 { return strokes[i] }
        }
        return nil
    }

    /// Where a stroke painted: as learnt when it was painted or drawn, else an estimate from its points and brush.
    func strokeArea(_ s: RecordedStroke) -> RasterRect? {
        if let known = paintedBounds[s.key] { return known }
        return liveStrokeBounds(s)
    }

    func liveStrokeById(_ id: String) -> RecordedStroke? { editableStroke(id) }

    /// The path-mapped paint a point edit of a stroke will paint with, or nil.
    private func editStrokePointsEffect(_ id: String, points: [PenPoint]?, transform: JSONObject?) -> PaintEffectPaint? {
        guard let stroke = liveStrokeById(id), let e = stroke.effect, e.map?.by == "path" else { return nil }
        if let points, !points.isEmpty { return strokeEffectWithPath(e, points) }
        guard let t = transform else { return nil }
        let b = strokeBounds(stroke.points)
        let o = t["origin"]?.objectValue
        let origin: (Double, Double) = o.map { ($0["x"]?.numberValue ?? 0, $0["y"]?.numberValue ?? 0) } ?? (b.x + b.width / 2, b.y + b.height / 2)
        let v = ReplayOptions(strokeIds: [], dx: t["dx"]?.numberValue, dy: t["dy"]?.numberValue, scale: t["scale"]?.numberValue, rotate: t["rotate"]?.numberValue, flipX: t["flipX"]?.boolValue)
        return varyStroke(stroke, variationAffine(v, origin)).effect
    }

    /// Renders a path-mapped stroke's new path, which `editStrokePoints` needs (it is synchronous).
    public func prepareEditStrokePointsEffect(_ id: String, points: [PenPoint]?, transform: JSONObject?) async throws {
        if let p = editStrokePointsEffect(id, points: points, transform: transform) { try await prepareEffectPaints([p]) }
    }

    /// Whether `prepareEditStrokePointsEffect` has to be awaited before this edit can run.
    public func strokeEditNeedsRender(_ id: String, points: [PenPoint]?, transform: JSONObject?) -> Bool {
        guard let p = editStrokePointsEffect(id, points: points, transform: transform) else { return false }
        return (effectPaintImage(p) ?? renderEffectPaintSync(p)) == nil
    }

    /**
     * The document with a layer's strokes set and its pixels redrawn. With `record` false (the same
     * strokes drawn for the colour scheme) the pixel lock doesn't apply and no event is recorded for replays.
     */
    func withLiveStrokes(_ d: PaintDocumentState, _ layer: PaintLayer, _ list: [RecordedStroke], record: Bool = true) throws -> PaintDocumentState {
        if record && isLayerLocked(layer.locks, .pixels) { throw PaintEditorError("Layer \"\(layer.name)\" has its pixels locked; unlock it (update_layer locks) first.") }
        let current = findLayer(d.layers, layer.id)?.layer ?? layer
        // Light is drawn with the strokes while any of them lays it (each stroke's twin dims or erases it too).
        let lit = list.contains { $0.brush.light.amount > 0 }
        let drawn = try drawLiveStrokes(current, list, light: lit)
        let next = d.with { o in
            o.layers = mapLayer(d.layers, layer.id) { $0.withSurface(drawn.surface, offset: LayerOffset(x: 0, y: 0)) }
            if let l = drawn.light, !l.tiles.isEmpty { o.settingLight(layer.id, l) } else { o.removingLight([layer.id]) }
            var live = o.liveStrokes ?? OrderedMap()
            live.set(layer.id, list)
            o.liveStrokes = live
            let prev = o.thick?.get(layer.id) ?? emptyThickChannels()
            let ch = ThickChannels(height: prev.height, material: prev.material, film: drawn.film, puff: prev.puff, puffStyle: prev.puffStyle, wax: prev.wax, flock: prev.flock, reflection: prev.reflection, sculpt: prev.sculpt, refraction: prev.refraction)
            if hasThickChannels(ch) {
                var t = o.thick ?? OrderedMap()
                t.set(layer.id, ch)
                o.thick = t
            } else if !prev.film.tiles.isEmpty {
                o.removingThick([layer.id])
            }
        }
        if !record { return next }
        return withPaintEvent(next, kind: "live-strokes", layerId: layer.id, data: ["strokes": .array(list.map(recordedStrokeJSON))], strokes: list)
    }

    /// Sets a stroke layer's strokes (a replay's `live-strokes` event); `nil` rasterizes it.
    func replaceLiveStrokes(_ layerId: String, _ strokes: [RecordedStroke]?) throws {
        let l = try pixelLayer(layerId, "set the strokes of")
        guard let strokes else {
            commit("Rasterize stroke layer", doc.with { d in
                var live = d.liveStrokes ?? OrderedMap()
                _ = live.delete(l.id)
                d.liveStrokes = live.isEmpty ? nil : live
            })
            return
        }
        // A stroke layer's list as a replay sets it, never a pixel layer's editable strokes (whose ids name the log).
        commit("Strokes", try withLiveStrokes(doc, l, strokes.map { var s = $0; s.layerId = l.id; return s }))
    }

    /// Draws one stroke onto `surface` of a plain copy of the layer; returns the result and the area it painted.
    /// With `light` (the layer's light channel so far, `.some(nil)` for none yet) the stroke's light
    /// twin paints it too and the result's `light` is the channel after it; without (nil), the
    /// layer's light is left out.
    private func drawLiveStroke(_ d: PaintDocumentState, _ plain: PaintLayer, _ surface: TiledSurface, _ st: RecordedStroke, _ film: TiledSurface = emptySurface(4, 0), light: TiledSurface?? = nil) throws -> (surface: TiledSurface, film: TiledSurface, bounds: RasterRect?, light: TiledSurface?) {
        var i = PaintStrokeInit(layerId: plain.id, color: st.color, seed: st.seed, copies: st.copies ?? [], load: st.load)
        i.fixedBrush = st.brush
        i.portalExits = st.portalExits ?? []
        // At a moment of live effects (`liveEffectAt`), a live stroke paints that frame of its effect.
        if let at = liveEffectAt, let e = st.effect, e.live { i.paint = framePaint(e, at).json } else { i.paint = st.effect?.json ?? st.paint?.json }
        i.snapToPerspective = false
        i.stencils = false
        i.maskStencils = st.stencils ?? []
        let baseDoc = d.with { o in
            o.layers = mapLayer(d.layers, plain.id) { _ in plain.withSurface(surface) }
            if !film.tiles.isEmpty || st.brush.iridescence != nil || st.brush.glitter != nil || st.brush.flock != nil {
                var t = o.thick ?? OrderedMap()
                let prev = t.get(plain.id) ?? emptyThickChannels()
                t.set(plain.id, ThickChannels(height: prev.height, material: prev.material, film: film, puff: prev.puff, puffStyle: prev.puffStyle, wax: prev.wax, flock: prev.flock, reflection: prev.reflection, sculpt: prev.sculpt, refraction: prev.refraction))
                o.thick = t
            }
            var lights = o.light ?? OrderedMap()
            if let light { lights.set(plain.id, light ?? emptyLight()) } else { _ = lights.delete(plain.id) }
            o.light = lights
        }
        let session = try sessionFor(baseDoc, i)
        try session.push(st.points)
        _ = try session.end()
        let area = redrawArea(session)
        // Only ever grown.
        let had = paintedBounds[st.key] ?? nil
        paintedBounds[st.key] = .some(had != nil && area != nil ? unionRect(had!, area!) : (area ?? had))
        let outLight: TiledSurface? = light == nil ? nil : (session.lightChannel ?? (light ?? nil))
        return (session.surfaceAfter ?? surface, session.filmChannel() ?? film, area, outLight)
    }

    /// A stroke layer's pixels drawn from its strokes, bottom first (every stroke drawn again). With
    /// `light`, the layer's light channel too: every stroke's light twin runs over it in order.
    /// With `base` (a pixel layer's tail), drawing starts from its pixels and light instead of nothing.
    func drawLiveStrokes(_ layer: PaintLayer, _ list: [RecordedStroke], light: Bool = false, base start: (surface: TiledSurface, light: TiledSurface?)? = nil) throws -> (surface: TiledSurface, film: TiledSurface, light: TiledSurface?) {
        let plain = layer.copy(visible: true, locks: .some(nil)).withSurface(layer.pixelSurface, offset: LayerOffset(x: 0, y: 0))
        let base = doc.with { $0.liveStrokes = nil }
        var surface = start?.surface ?? emptySurface(4)
        var film = emptySurface(4, 0)
        var lightSoFar: TiledSurface? = light ? start?.light : nil
        for st in list {
            let r = try drawLiveStroke(base, plain, surface, st, film, light: light ? .some(lightSoFar) : nil)
            surface = r.surface
            film = r.film
            if light { lightSoFar = r.light }
        }
        return (surface, film, lightSoFar)
    }
}

/// A stroke as tools return it: its points (or how many), bounds and whether it is live (editable).
func strokeSummary(_ s: RecordedStroke, withPoints: Bool, live: Bool) -> JSONValue {
    let xs = s.points.map(\.x), ys = s.points.map(\.y)
    let pad = s.brush.tip.size / 2
    let minX = xs.min() ?? .nan, maxX = xs.max() ?? .nan, minY = ys.min() ?? .nan, maxY = ys.max() ?? .nan
    return [
        "id": .string(s.id), "layerId": .string(s.layerId), "brushId": .string(s.brush.id), "brushName": .string(s.brush.name), "color": .string(s.color),
        "points": withPoints ? .array(s.points.map(\.json)) : .number(Double(s.points.count)),
        "seed": .number(Double(s.seed)), "copies": .number(Double(s.copies?.count ?? 0)), "portalExits": .number(Double(s.portalExits?.count ?? 0)), "live": .bool(live),
        "bounds": ["x": .number(JS.floor(minX - pad)), "y": .number(JS.floor(minY - pad)), "width": .number(JS.ceil(maxX - minX + 2 * pad)), "height": .number(JS.ceil(maxY - minY + 2 * pad))],
    ]
}

/// The handlers of the stroke tools this port implements.
func paintStrokeHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["get_live_stroke"] = { _ in ["live": false] }
    h["list_strokes"] = { a in
        let layerId = a["layerId"]?.stringValue
        if let layerId, c.getLayer(layerId) == nil { throw PaintEditorError("Unknown layer \"\(layerId)\". Call list_layers for the ids.") }
        let liveAll = c.allEditableStrokes()
        let editable = Set(liveAll.map(\.id))
        let live = a["live"] == .bool(true)
        var all = live ? liveAll : c.doc.strokes
        if let layerId { all = all.filter { $0.layerId == layerId } }
        let ids = a["ids"]?.arrayValue?.compactMap(\.stringValue)
        let picked = ids.map { ids in all.filter { ids.contains($0.id) } } ?? Array(all.suffix(Int(a["last"]?.numberValue ?? 100)))
        if let ids { for id in ids where !all.contains(where: { $0.id == id }) { throw PaintEditorError("Unknown stroke \"\(id)\". Call list_strokes without ids for the ids.") } }
        return ["total": .number(Double(all.count)), "strokes": .array(picked.map { s in
            // A stroke layer's log keeps each stroke as first painted: only the one in its list now is live.
            let layerList = c.doc.liveStrokes?.get(s.layerId)
            let isLive = live || (editable.contains(s.id) && (layerList.map { $0.contains { $0.key == s.key } } ?? true))
            let sum = strokeSummary(s, withPoints: ids != nil, live: isLive)
            if isLive { return sum }
            let why = layerList != nil ? "An earlier version of a stroke layer’s stroke (the layer holds it as edited since); list_strokes {live: true} lists it as it is now." : c.getLayer(s.layerId) != nil ? BAKED_STROKE_REASON : "Its layer was deleted."
            var o = sum.objectValue!
            o["notEditable"] = .string(why)
            return .object(o)
        })]
    }
    h["stroke_at"] = { a in
        let s = try c.liveStrokeAt(a["layerId"]?.stringValue, a["x"]?.numberValue ?? .nan, a["y"]?.numberValue ?? .nan)
        return ["stroke": s.map { strokeSummary($0, withPoints: false, live: true) } ?? .null]
    }
    h["update_stroke"] = { a in
        let id = a["id"]?.stringValue ?? ""
        let update = a.without("id")
        if update.isEmpty { throw PaintEditorError("Pass at least one change: brushId, brush, color, paint or seed.") }
        var changes: JSONObject? = nil
        if let patch = update["brush"]?.objectValue {
            guard let stroke = c.editableStroke(id) else { throw PaintEditorError("Stroke \"\(id)\" can't be edited now. Call list_strokes {live: true} for the ids of editable strokes.") }
            if let bid = update["brushId"]?.stringValue { changes = try c.brushChanges(patch, from: bid) } else { changes = try c.brushChanges(patch, fromBrush: stroke.brush) }
        }
        if let paint = update["paint"], isPaintEffectPaint(paint), var e = readPaintEffectPaint(paint) {
            if let stroke = c.liveStrokeById(id) { e = c.strokeEffectWithPath(e, stroke.points) }
            try await c.prepareEffectPaints([e])
        }
        let r = try c.updateStroke(id, brushId: update["brushId"]?.stringValue, brushChanges: changes, color: update["color"]?.stringValue, paint: update["paint"], seed: update["seed"]?.numberValue)
        return ["stroke": strokeSummary(r.stroke, withPoints: false, live: true), "bounds": r.bounds.json]
    }
    h["edit_stroke_points"] = { a in
        let id = a["id"]?.stringValue ?? ""
        let points = a["points"]?.arrayValue?.compactMap(PenPoint.init(json:))
        let transform = a["transform"]?.objectValue
        try await c.prepareEditStrokePointsEffect(id, points: points, transform: transform)
        let r = try c.editStrokePoints(id, points: points, transform: transform)
        return ["stroke": strokeSummary(r.stroke, withPoints: true, live: true), "bounds": r.bounds.json]
    }
    h["reorder_stroke"] = { a in ["order": .array(try c.reorderStroke(a["id"]?.stringValue ?? "", Int(a["index"]?.numberValue ?? 0)).map { .string($0) })] }
    h["remove_strokes"] = { a in .object(try c.removeStrokes(a["ids"]?.arrayValue?.compactMap(\.stringValue) ?? [])) }
    h["convert_to_stroke_layer"] = { a in try c.convertToLiveStrokes(a["layerId"]?.stringValue).json }
    h["rasterize_stroke_layer"] = { a in try c.rasterizeLiveStrokes(a["layerId"]?.stringValue).json }
    return h
}
