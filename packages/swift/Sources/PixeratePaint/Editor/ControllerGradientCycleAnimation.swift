import Foundation
import PixerateCore
import PixerateRaster

/**
 * View-only post-stroke gradient colour cycling animations (`motion.cycleDuration` / `cycleTurns`,
 * `gradientCycleAnimations` in `controller.ts`).
 *
 * A cycling stroke commits its final settled pixels (`paintPhase == 0`) at once so tools, saving,
 * export and `pickColor` see them. When its brush has `cycle.duration > 0` over a gradient, the
 * view plays back a rapid spectrum spin that decelerates smoothly onto those committed pixels over
 * `duration` seconds (`gradientCyclePhase`). An animation drops as soon as its layer's document
 * surface changes (undo, redo, another stroke).
 *
 * Nothing plays without a clock: headless callers without `stepGradientCycleAnimations` see the
 * committed pixels.
 */
final class GradientCyclePlayback {
    struct Animation {
        /// The committed layer surface the animation settles onto (stale once the layer's surface changes).
        let base: TiledSurface
        /// The frame the view shows now.
        var surface: TiledSurface
        let initValues: StrokeSessionInit
        let points: [PenPoint]
        let maskStencils: [Stencil]?
        let bounds: RasterRect?
        let durationMs: Double
        let turns: Double
        var startAt: Double?
    }

    struct Pending {
        let strokeId: String
        let layerId: String
        let initValues: StrokeSessionInit
        let points: [PenPoint]
        let maskStencils: [Stencil]?
        let bounds: RasterRect
        let durationMs: Double
        let turns: Double
    }

    var animations: [(layerId: String, animation: Animation)] = []
    var pending: Pending?
    var clocked = false
}

extension PaintEditorController {
    /// Captures the stroke snapshot right before commit so a post-stroke gradient cycle animation can replay it.
    func noteGradientCycleAnimation(_ session: PaintStrokeSession, strokeId: String) {
        let b = session.initValues.brush
        guard let cycle = b.cycle,
              cycle.duration > 0,
              session.initValues.paint != nil,
              session.initValues.wet == nil,
              session.initValues.scraper == nil,
              b.engine != "sticker",
              b.engine != "antimatter",
              let bounds = session.result?.bounds,
              !session.points.isEmpty else {
            gradientCyclePlayback.pending = nil
            return
        }
        let durationMs = JS.round(cycle.duration * 1000)
        guard durationMs > 0 else {
            gradientCyclePlayback.pending = nil
            return
        }
        var replayInit = session.initValues
        replayInit.inputFilter = nil
        replayInit.portals = nil
        replayInit.portalExits = session.portalExits()
        replayInit.light = nil
        replayInit.fluor = nil
        replayInit.thermo = nil
        replayInit.chroma = nil
        replayInit.phosphor = nil
        replayInit.ferro = nil
        replayInit.relief = nil
        gradientCyclePlayback.pending = GradientCyclePlayback.Pending(
            strokeId: strokeId,
            layerId: session.layerId,
            initValues: replayInit,
            points: session.points,
            maskStencils: session.maskStencils,
            bounds: bounds,
            durationMs: durationMs,
            turns: cycle.turns
        )
    }

    private func renderGradientCycleFrame(_ initValues: StrokeSessionInit, _ points: [PenPoint], _ maskStencils: [Stencil]?, _ elapsed: Double, _ durationMs: Double, _ turns: Double) -> TiledSurface {
        let phase = gradientCyclePhase(elapsed, durationMs, turns)
        var frameInit = initValues
        frameInit.paintPhase = phase
        guard let session = try? PaintStrokeSession(frameInit) else { return initValues.surface }
        session.maskStencils = maskStencils
        _ = try? session.push(points)
        _ = try? session.end()
        return session.surfaceAfter ?? initValues.surface
    }

    /// After commit: queues the gradient cycle animation noted by `noteGradientCycleAnimation`.
    func queueGradientCycleAnimation(after result: PaintStrokeResult) {
        guard let p = gradientCyclePlayback.pending else { return }
        gradientCyclePlayback.pending = nil
        guard p.strokeId == result.strokeId, !previewing, let l = findLayer(doc.layers, p.layerId)?.layer, l.isPixel, let committed = l.surface else { return }
        let startSurface = gradientCyclePlayback.clocked
            ? renderGradientCycleFrame(p.initValues, p.points, p.maskStencils, 0, p.durationMs, p.turns)
            : committed
        let anim = GradientCyclePlayback.Animation(
            base: committed,
            surface: startSurface,
            initValues: p.initValues,
            points: p.points,
            maskStencils: p.maskStencils,
            bounds: p.bounds,
            durationMs: p.durationMs,
            turns: p.turns,
            startAt: nil
        )
        gradientCyclePlayback.animations.removeAll { $0.layerId == p.layerId }
        gradientCyclePlayback.animations.append((p.layerId, anim))
        if gradientCyclePlayback.clocked { emit([p.bounds]) }
    }

    /// Whether any layer has a view-only post-stroke gradient colour cycle animation in flight (stale ones are dropped).
    public func hasActiveGradientCycleAnimations() -> Bool {
        if gradientCyclePlayback.animations.isEmpty { return false }
        gradientCyclePlayback.animations.removeAll { entry in
            guard let l = findLayer(doc.layers, entry.layerId)?.layer, l.isPixel, let s = l.surface else { return true }
            return s !== entry.animation.base
        }
        return !gradientCyclePlayback.animations.isEmpty
    }

    /// The layers playing a gradient cycle now (live growth holds off until settled, matching TS).
    public func gradientCycleAnimatingLayerIds() -> Set<String> {
        hasActiveGradientCycleAnimations() ? Set(gradientCyclePlayback.animations.map(\.layerId)) : []
    }

    /// Advances view-only gradient cycle animations to `now` (ms). Returns true when any animation stepped.
    @discardableResult
    public func stepGradientCycleAnimations(_ now: Double) -> Bool {
        gradientCyclePlayback.clocked = true
        if !hasActiveGradientCycleAnimations() { return false }
        var dirty: [RasterRect] = []
        var anyChanged = false
        var kept: [(layerId: String, animation: GradientCyclePlayback.Animation)] = []
        for (id, var c) in gradientCyclePlayback.animations {
            if c.startAt == nil { c.startAt = now }
            let elapsed = Swift.max(0, now - c.startAt!)
            if elapsed >= c.durationMs {
                if let b = c.bounds { dirty.append(b) }
                anyChanged = true
                continue
            }
            c.surface = renderGradientCycleFrame(c.initValues, c.points, c.maskStencils, elapsed, c.durationMs, c.turns)
            if let b = c.bounds { dirty.append(b) }
            anyChanged = true
            kept.append((id, c))
        }
        gradientCyclePlayback.animations = kept
        if anyChanged { emit(dirty.isEmpty ? nil : dirty) }
        return anyChanged
    }

    /// The frame a layer's gradient cycle animation shows now, or nil when idle.
    public func gradientCycleAnimationSurface(_ layerId: String) -> TiledSurface? {
        guard hasActiveGradientCycleAnimations() else { return nil }
        return gradientCyclePlayback.animations.first { $0.layerId == layerId }?.animation.surface
    }

    /// `layers` with gradient cycle frames in place of their layers' surfaces (`animatedView`).
    func gradientCycleViewLayers(_ layers: [PaintLayer]) -> (layers: [PaintLayer], cycling: Bool) {
        guard gradientCyclePlayback.clocked, liveStroke == nil, hasActiveGradientCycleAnimations() else { return (layers, false) }
        var out = layers
        var cycling = false
        for (id, c) in gradientCyclePlayback.animations {
            guard let l = findLayer(out, id)?.layer, l.isPixel, l.surface === c.base else { continue }
            out = mapLayer(out, id) { $0.withSurface(c.surface) }
            cycling = true
        }
        return (out, cycling)
    }
}
