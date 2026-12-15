import Foundation
import PixerateCore
import PixerateRaster

/**
 * View-only post-stroke oil-slick thin-film settling animations (`iridescence.settle > 0`,
 * `filmSettleAnimations` in `controller.ts`).
 *
 * A settling oil-slick stroke commits its final settled `ThickChannels.film` immediately so tools,
 * saving, export and `compositePixels` see it. When its brush has `settle > 0`, the viewport
 * (`view: true`) animates the flowing contour thicknesses easing smoothly onto the committed film.
 * The animation drops automatically as soon as `doc.thick?[layerId]?.film` changes (`undo`,
 * `redo`, or another stroke).
 */
final class FilmSettlePlayback {
    struct Animation {
        /// The committed thin-film surface the animation settles onto (stale once replaced).
        let baseFilm: TiledSurface
        /// The thin-film surface shown in the viewport now.
        var film: TiledSurface
        let mask: TiledSurface
        let offset: LayerOffset
        let contour: Double
        let bounds: RasterRect?
        let durationMs: Double
        var startAt: Double?
    }

    struct Pending {
        let strokeId: String
        let layerId: String
        let offset: LayerOffset
        let data: FilmSettleData
    }

    var animations: [(layerId: String, animation: Animation)] = []
    var pending: Pending?
    var clocked = false
}

extension PaintEditorController {
    /// Captures the stroke's film settle mask when `endStroke` records an `iridescence.settle > 0` stroke.
    func noteFilmSettleAnimation(_ session: PaintStrokeSession, strokeId: String) {
        guard let data = session.filmSettleData() else {
            filmSettlePlayback.pending = nil
            return
        }
        filmSettlePlayback.pending = FilmSettlePlayback.Pending(
            strokeId: strokeId,
            layerId: session.layerId,
            offset: session.offset,
            data: data
        )
    }

    /// Queues the pending oil-slick film settle animation right after its stroke commits.
    func queueFilmSettleAnimation(after result: PaintStrokeResult) {
        guard let p = filmSettlePlayback.pending else { return }
        filmSettlePlayback.pending = nil
        guard p.strokeId == result.strokeId, !previewing, p.data.duration > 0, !p.data.mask.tiles.isEmpty else { return }
        let durationMs = JS.round(p.data.duration * 1000)
        guard durationMs > 0, let committedFilm = doc.thick?.get(p.layerId)?.film else { return }
        let initialFilm = filmSettlePlayback.clocked
            ? renderFilmSettleSurface(committedFilm, p.data.mask, p.offset, p.data.contour, 1)
            : committedFilm
        let anim = FilmSettlePlayback.Animation(
            baseFilm: committedFilm,
            film: initialFilm,
            mask: p.data.mask,
            offset: p.offset,
            contour: p.data.contour,
            bounds: result.bounds,
            durationMs: durationMs,
            startAt: nil
        )
        filmSettlePlayback.animations.removeAll { $0.layerId == p.layerId }
        filmSettlePlayback.animations.append((p.layerId, anim))
        if filmSettlePlayback.clocked { emit(result.bounds.map { [$0] }) }
    }

    /// Whether any layer has a view-only oil-slick film settling animation in flight (prunes stale entries).
    public func hasActiveFilmSettleAnimations() -> Bool {
        if filmSettlePlayback.animations.isEmpty { return false }
        filmSettlePlayback.animations.removeAll { entry in
            guard let film = doc.thick?.get(entry.layerId)?.film else { return true }
            return film !== entry.animation.baseFilm
        }
        return !filmSettlePlayback.animations.isEmpty
    }

    /// The layers settling oil film now (live culture growth waits for them, matching TS).
    public func filmSettleAnimatingLayerIds() -> Set<String> {
        hasActiveFilmSettleAnimations() ? Set(filmSettlePlayback.animations.map(\.layerId)) : []
    }

    /// Advances view-only oil-slick film settling animations to `now` (ms). Returns true when any animation stepped.
    @discardableResult
    public func stepFilmSettleAnimations(_ now: Double) -> Bool {
        filmSettlePlayback.clocked = true
        if !hasActiveFilmSettleAnimations() { return false }
        var dirty: [RasterRect] = []
        var anyChanged = false
        var kept: [(layerId: String, animation: FilmSettlePlayback.Animation)] = []
        for (id, var a) in filmSettlePlayback.animations {
            if a.startAt == nil { a.startAt = now }
            let elapsed = Swift.max(0, now - a.startAt!)
            let flux = oilSettleFlux(elapsed, a.durationMs)
            if flux <= 0 {
                if let b = a.bounds { dirty.append(b) }
                anyChanged = true
                continue
            }
            a.film = renderFilmSettleSurface(a.baseFilm, a.mask, a.offset, a.contour, flux)
            if let b = a.bounds { dirty.append(b) }
            anyChanged = true
            kept.append((id, a))
        }
        filmSettlePlayback.animations = kept
        if anyChanged { emit(dirty.isEmpty ? nil : dirty) }
        return anyChanged
    }

    /// The thin-film surface a layer's settle animation shows now, or nil when idle.
    public func filmSettleAnimationSurface(_ layerId: String) -> TiledSurface? {
        guard hasActiveFilmSettleAnimations() else { return nil }
        guard let a = filmSettlePlayback.animations.first(where: { $0.layerId == layerId })?.animation else { return nil }
        if !filmSettlePlayback.clocked && a.startAt == nil { return nil }
        return a.film
    }
}
