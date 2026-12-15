import Foundation
import PixerateCore
import PixerateRaster

/**
 * View-only outward water-ripple propagation animations (`controller.ts`: `startRippleAnimation`,
 * `stepRippleAnimations`, `clearRippleAnimation`).
 *
 * A ripple stroke commits its final pixels across target layers at once. When its brush has
 * `duration > 0`, the canvas view then plays the wave front radiating outward from `progress = 0`
 * to `1` on an ease-out curve. The animation is dropped as soon as the document or target surfaces
 * change (undo, redo, another stroke). Headless callers always see committed pixels until
 * `stepRippleAnimations` ticks.
 */

final class RipplePlayback {
    struct Animation {
        let driver: RippleStrokeDriver
        let committedDoc: PaintDocumentState
        let dirty: RasterRect?
        let durationMs: Double
        var startAt: Double?
        var surfaces: [String: (base: TiledSurface, surface: TiledSurface)]
    }

    struct Pending {
        let strokeId: String
        let driver: RippleStrokeDriver
    }

    var active: Animation?
    var pending: Pending?
    var clocked = false
}

extension PaintEditorController {
    /// Called by `endStroke` when a session finished with a `RippleStrokeDriver`.
    func noteRippleDriver(_ session: PaintStrokeSession, strokeId: String) {
        guard let driver = session.rippleDriverInstance else {
            ripplePlayback.pending = nil
            return
        }
        ripplePlayback.pending = RipplePlayback.Pending(strokeId: strokeId, driver: driver)
    }

    /// After a stroke committed: starts the outward wave animation if it belongs to this stroke.
    func startPendingRippleAnimation(after result: PaintStrokeResult) {
        guard let p = ripplePlayback.pending else { return }
        ripplePlayback.pending = nil
        guard p.strokeId == result.strokeId, !previewing else { return }
        let duration = brushRipple(p.driver.initValues.brush).duration
        let durationMs = JS.round(duration * 1000.0)
        guard durationMs > 0 else { return }
        let changedSet = Set(p.driver.rippleResult().layers)
        var surfaces: [String: (base: TiledSurface, surface: TiledSurface)] = [:]
        for tgt in p.driver.initValues.targets where tgt.editable && changedSet.contains(tgt.id) {
            guard let l = findLayer(doc.layers, tgt.id)?.layer, l.isPixel, let committed = l.surface else { continue }
            surfaces[tgt.id] = (committed, tgt.base)
        }
        guard !surfaces.isEmpty else { return }
        clearRippleAnimation()
        ripplePlayback.active = RipplePlayback.Animation(
            driver: p.driver,
            committedDoc: doc,
            dirty: result.bounds,
            durationMs: durationMs,
            startAt: nil,
            surfaces: surfaces
        )
        if ripplePlayback.clocked { emit(result.bounds.map { [$0] }) }
    }

    /// Whether any layer has a view-only outward ripple animation in flight (stale ones are dropped).
    public func hasActiveRippleAnimations() -> Bool {
        guard var anim = ripplePlayback.active else { return false }
        if doc !== anim.committedDoc {
            ripplePlayback.active = nil
            return false
        }
        var kept: [String: (base: TiledSurface, surface: TiledSurface)] = [:]
        for (id, r) in anim.surfaces {
            if let l = findLayer(doc.layers, id)?.layer, l.isPixel, l.surface === r.base {
                kept[id] = r
            }
        }
        if kept.isEmpty {
            ripplePlayback.active = nil
            return false
        }
        anim.surfaces = kept
        ripplePlayback.active = anim
        return true
    }

    /// Layer ids currently animating a ripple wave (live culture growth waits on these).
    public func rippleAnimatingLayerIds() -> Set<String> {
        hasActiveRippleAnimations() ? Set(ripplePlayback.active?.surfaces.keys.map { $0 } ?? []) : []
    }

    /**
     * Advances view-only outward ripple animations to `now` (ms). Returns true when any animation
     * stepped and emits where they redrew.
     */
    @discardableResult
    public func stepRippleAnimations(_ now: Double) -> Bool {
        ripplePlayback.clocked = true
        guard hasActiveRippleAnimations(), var anim = ripplePlayback.active else { return false }
        if liveStroke != nil { return false }
        if anim.startAt == nil { anim.startAt = now }
        let elapsed = Swift.max(0.0, now - anim.startAt!)
        if elapsed >= anim.durationMs {
            clearRippleAnimation(emitDirty: true)
            return true
        }
        let u = Swift.max(0.0, Swift.min(1.0, elapsed / anim.durationMs))
        let t = 1.0 - (1.0 - u) * (1.0 - u)
        let frames = anim.driver.renderAtProgress(t)
        var next: [String: (base: TiledSurface, surface: TiledSurface)] = [:]
        for f in frames {
            guard let l = findLayer(doc.layers, f.id)?.layer, l.isPixel, let committed = l.surface else { continue }
            next[f.id] = (committed, f.surface)
        }
        anim.surfaces = next
        ripplePlayback.active = anim
        emit(anim.dirty.map { [$0] })
        return true
    }

    /// Stops any active ripple animation.
    func clearRippleAnimation(emitDirty: Bool = false) {
        ripplePlayback.pending = nil
        guard let anim = ripplePlayback.active else { return }
        ripplePlayback.active = nil
        if emitDirty { emit(anim.dirty.map { [$0] }) }
    }

    /// The frame a layer's ripple animation shows now, or nil when inactive.
    public func rippleAnimationSurface(_ layerId: String) -> TiledSurface? {
        guard hasActiveRippleAnimations() else { return nil }
        return ripplePlayback.active?.surfaces[layerId]?.surface
    }

    /// `layers` with active ripple frames substituted (`renderLayers` when `view` is true).
    func rippleViewLayers(_ layers: [PaintLayer]) -> (layers: [PaintLayer], animating: Bool) {
        guard ripplePlayback.clocked, liveStroke == nil, hasActiveRippleAnimations(), let anim = ripplePlayback.active else {
            return (layers, false)
        }
        var out = layers
        var animating = false
        for (id, r) in anim.surfaces {
            guard let l = findLayer(out, id)?.layer, l.isPixel, l.pixelSurface === r.base else { continue }
            out = mapLayer(out, id) { $0.withSurface(r.surface) }
            animating = true
        }
        return (out, animating)
    }
}
