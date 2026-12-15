import Foundation
import PixerateCore
import PixerateRaster

/// A replay's variation (`StrokeVariation` plus what `replay_strokes` takes).
public struct ReplayOptions {
    public var strokeIds: [String]
    public var dx: Double?
    public var dy: Double?
    public var scale: Double?
    public var rotate: Double?
    public var flipX: Bool?
    public var origin: (x: Double, y: Double)?
    public var pressureScale: Double?
    public var layerId: String?
    public var color: String?
    public var brushId: String?
    public var repeatCount: Int?

    /// Public so hosts outside the module can build one (#747).
    public init(
        strokeIds: [String],
        dx: Double? = nil,
        dy: Double? = nil,
        scale: Double? = nil,
        rotate: Double? = nil,
        flipX: Bool? = nil,
        origin: (x: Double, y: Double)? = nil,
        pressureScale: Double? = nil,
        layerId: String? = nil,
        color: String? = nil,
        brushId: String? = nil,
        repeatCount: Int? = nil
    ) {
        self.strokeIds = strokeIds
        self.dx = dx
        self.dy = dy
        self.scale = scale
        self.rotate = rotate
        self.flipX = flipX
        self.origin = origin
        self.pressureScale = pressureScale
        self.layerId = layerId
        self.color = color
        self.brushId = brushId
        self.repeatCount = repeatCount
    }
}

/// The affine map of a variation about `origin`.
func variationAffine(_ v: ReplayOptions, _ origin: (x: Double, y: Double)) -> Affine {
    let s = v.scale ?? 1
    let a = ((v.rotate ?? 0) * Double.pi) / 180
    let cos = JS.cos(a) * s
    let sin = JS.sin(a) * s
    let fx = v.flipX == true ? -1.0 : 1.0
    // Translate to the origin, flip, rotate (clockwise with y down) and scale, translate back, move.
    let linear: Affine = [cos * fx, -sin, sin * fx, cos, 0, 0]
    let toOrigin: Affine = [1, 0, 0, 1, -origin.x, -origin.y]
    let back: Affine = [1, 0, 0, 1, origin.x + (v.dx ?? 0), origin.y + (v.dy ?? 0)]
    return composeAffine(back, composeAffine(linear, toOrigin))
}

extension PaintEditorController {
    /**
     * Brushes vector path data (SVG `d`, document pixels) with the active brush, or `brushId` /
     * `brush`, as if drawn by hand: one recorded stroke per subpath, sampled every `spacing` px
     * with an optional `pressure` profile along each. All of it is one undo step.
     */
    public func strokePath(_ path: String, spacing: Double?, pressure: [Double]?, speed: Double? = nil, _ i: PaintStrokeInit) throws -> JSONObject {
        try requireNoLiveGroup("painting")
        if path.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw PaintEditorError("path is empty; give SVG path data in document pixels, e.g. \"M 10 10 C 40 0 80 60 120 30\".") }
        let subpaths = try samplePath(path, spacing: spacing, pressure: pressure, speed: speed)
        let before = doc
        var d = doc
        var bounds: RasterRect? = nil
        var dabs = 0
        var strokeIds: [String] = []
        var portals: [JSONValue] = []
        var wells: [JSONValue] = []
        var portalExits: [JSONValue] = []
        var exitsTaken = false
        var last: (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush)? = nil
        for (k, points) in subpaths.enumerated() {
            var init_ = i
            if let s = i.seed { init_.seed = s + k }
            init_.start = Point2(x: points[0].x, y: points[0].y)
            let run: (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush)
            do { run = try runStroke(d, init_, points) } catch {
                wetOp = nil
                wet.driver = nil
                throw error
            }
            last = run
            d = run.doc
            bounds = unionRectOpt(bounds, run.result.bounds)
            dabs += run.result.dabs
            if let id = run.result.strokeId { strokeIds.append(id) }
            if let p = run.result.portal { portals.append(p) }
            if let w = run.result.gravityWell { wells.append(.object(w.info)) }
            if let exits = run.result.portalExits {
                exitsTaken = true
                if let sid = run.result.strokeId {
                    for e in exits {
                        var o = e.json
                        o["strokeId"] = .string(sid)
                        portalExits.append(.object(o))
                    }
                }
            }
        }
        if let run = last, let load = run.result.mixerLoad { keepLoad(run.brush, load) }
        var echoes: [PendingEcho] = []
        var shyMoves: [ShyMove] = []
        if d !== before || wetOp != nil {
            let echoed = withEchoSchedule(withWetEvents(d), strokeIds)
            echoes = echoed.scheduled
            commit("\(last?.brush.name ?? "Brush") path stroke", echoed.doc, before: before)
            shyMoves = lastShyMoves
            if let run = last {
                queueVortexAnimation(after: run.result)
                startPendingRippleAnimation(after: run.result)
                queueGradientCycleAnimation(after: run.result)
                queueFilmSettleAnimation(after: run.result)
            }
            for sid in strokeIds {
                if let recorded = doc.strokes.first(where: { $0.id == sid }) {
                    recordMutationStroke(recorded, paintedBounds[recorded.key] ?? nil)
                }
            }
        } else {
            emit()
        }
        let layerId = last?.result.layerId ?? i.layerId ?? doc.activeLayerId ?? ""
        var out: JSONObject = ["layerId": .string(layerId), "bounds": rectJSON(bounds), "dabs": .number(Double(dabs)), "strokeIds": .array(strokeIds.map { .string($0) })]
        if let load = last?.result.mixerLoad { out["mixerLoad"] = loadResult(load) }
        if let w = last?.result.wet { out["wet"] = .bool(w) }
        if let am = last?.result.antimatter { out["antimatter"] = am.json }
        if let v = last?.result.vortex { out["vortex"] = v.json }
        if let rp = last?.result.ripple { out["ripple"] = rp.json }
        if !portals.isEmpty { out["portals"] = .array(portals) }
        if !wells.isEmpty { out["gravityWells"] = .array(wells) }
        if exitsTaken { out["portalExits"] = .array(portalExits) }
        if !echoes.isEmpty { out["echoes"] = scheduledEchoesJSON(echoes) }
        if !shyMoves.isEmpty { out["shyMoves"] = shyMovesJSON(shyMoves) }
        return out
    }

    /**
     * Paints many strokes from data as one undo step: one brush (and facets) and one layer for all
     * of them (`shared`), each stroke with its own points and, optionally, its own colour or paint
     * and seed. Every stroke behaves as `paintStroke`. All strokes are checked before any is painted;
     * if one fails, none is kept.
     */
    public func paintStrokes(_ shared: PaintStrokeInit, strokes: [PaintStrokesItem]) throws -> JSONObject {
        if strokes.isEmpty { throw PaintEditorError("strokes is empty; give at least one stroke with points.") }
        if strokes.count > MAX_BATCH_STROKES {
            throw PaintEditorError("strokes has \(strokes.count) strokes; send at most \(MAX_BATCH_STROKES) in one call and the rest in another.")
        }
        var total = 0
        var checked: [PaintStrokesItem] = []
        for (k, s) in strokes.enumerated() {
            var item = s
            do { item.points = try checkPoints(s.points) } catch let e as PaintEditorError {
                throw PaintEditorError("strokes[\(k)].\(e.message)")
            }
            total += item.points.count
            checked.append(item)
        }
        if total > MAX_BATCH_POINTS {
            throw PaintEditorError("strokes has \(total) points in all; send at most \(MAX_BATCH_POINTS) in one call and the rest in another.")
        }
        let brushName = shared.brushId.flatMap { getBrush($0)?.name } ?? brush.name
        return try group("\(brushName) strokes") {
            var bounds: RasterRect? = nil
            var dabs = 0
            var strokeIds: [String] = []
            var last: PaintStrokeResult? = nil
            for item in checked {
                var i = shared
                if let c = item.color { i.color = c }
                if let p = item.paint { i.paint = p }
                if let s = item.seed { i.seed = s }
                let r = try paintStroke(i, points: item.points)
                last = r
                bounds = unionRectOpt(bounds, r.bounds)
                dabs += r.dabs
                if let id = r.strokeId { strokeIds.append(id) }
            }
            var out: JSONObject = [
                "layerId": .string(last?.layerId ?? shared.layerId ?? doc.activeLayerId ?? ""),
                "bounds": rectJSON(bounds),
                "dabs": .number(Double(dabs)),
                "strokeIds": .array(strokeIds.map { .string($0) }),
                "count": .number(Double(checked.count)),
            ]
            if let load = last?.mixerLoad { out["mixerLoad"] = loadResult(load) }
            if let w = last?.wet { out["wet"] = .bool(w) }
            return out
        }
    }

    /**
     * Replays recorded strokes, varied (moved, scaled, rotated, flipped, recoloured, with another
     * brush or layer), `repeat` times: all of it one undo step. Returns the new strokes.
     */
    public func replayStrokes(_ options: ReplayOptions) throws -> JSONObject {
        try requireNoLiveGroup("replaying strokes")
        if options.strokeIds.isEmpty { throw PaintEditorError("strokeIds is empty; pass ids from list_strokes.") }
        let strokes = try options.strokeIds.map { id in
            guard let s = doc.strokes.first(where: { $0.id == id }) else { throw PaintEditorError("Unknown stroke \"\(id)\". Call list_strokes for the ids.") }
            return s
        }
        let repeatCount = options.repeatCount ?? 1
        if repeatCount < 1 || repeatCount > 100 { throw PaintEditorError("repeat \(repeatCount) is out of range; use 1..100.") }
        if let s = options.scale, !(s > 0 && s <= 20) { throw PaintEditorError("scale \(jsText(s)) is out of range; use above 0 up to 20.") }
        if let c = options.color { _ = try parseColor(.string(c)) }
        if let b = options.brushId { _ = try requireEntry(b) }
        if let l = options.layerId { _ = try paintTarget(l, "replay onto") }
        var origin = options.origin
        if origin == nil {
            let b = strokeBounds(strokes.flatMap(\.points))
            origin = (b.x + b.width / 2, b.y + b.height / 2)
        }
        let step = variationAffine(options, origin!)
        var d = doc
        var bounds: RasterRect? = nil
        var ids: [String] = []
        var layerIds: [String] = []
        var m: Affine = IDENTITY_AFFINE
        for _ in 0..<repeatCount {
            m = [step[0] * m[0] + step[1] * m[2], step[0] * m[1] + step[1] * m[3], step[2] * m[0] + step[3] * m[2], step[2] * m[1] + step[3] * m[3], step[0] * m[4] + step[1] * m[5] + step[4], step[2] * m[4] + step[3] * m[5] + step[5]]
            for s in strokes {
                let v = varyStroke(s, m, pressureScale: options.pressureScale ?? 1)
                var brush = v.brush
                if let bid = options.brushId {
                    let b = try requireEntry(bid).brush
                    var tip = b.tip.json.objectValue!
                    tip["size"] = .number(b.tip.size * (v.brush.tip.size / s.brush.tip.size))
                    brush = normalizePaintBrush(["tip": .object(tip)], b)
                }
                let layerId = options.layerId ?? s.layerId
                if findLayer(d.layers, layerId) == nil { throw PaintEditorError("Stroke \"\(s.id)\" was painted on layer \"\(layerId)\", which no longer exists; pass layerId to replay it elsewhere.") }
                // The recorded load replays the stroke exactly; a recolour reloads the reservoir with the new colour.
                var load = s.load
                if var l = load, let c = options.color, l.reservoir != nil {
                    l.reservoir = hexToRgb8(c).map { Double($0) / 255 }
                    load = l
                }
                var i = PaintStrokeInit(layerId: layerId, color: options.color ?? s.color, brush: nil, seed: s.seed, copies: v.copies ?? [])
                i.fixedBrush = brush
                i.portalExits = v.portalExits ?? []
                i.stencils = false
                i.maskStencils = []
                i.deposit = .some(s.deposit)
                if options.layerId == nil, let targets = s.targets { i.targets = targets }
                // Gradient paint replays as recorded; a recolour paints the one new colour.
                if let e = v.effect, options.color == nil { i.paint = e.json } else if let p = v.paint, options.color == nil { i.paint = p.json }
                if let load, options.brushId == nil { i.load = load }
                let run = try runStroke(d, i, v.points)
                d = run.doc
                bounds = unionRectOpt(bounds, run.result.bounds)
                if let id = run.result.strokeId { ids.append(id) }
                if !layerIds.contains(layerId) { layerIds.append(layerId) }
            }
        }
        if d !== doc { commit(strokes.count == 1 && repeatCount == 1 ? "Replay stroke" : "Replay strokes", d) }
        effectPaintBatch = 0
        trimEffectPaints()
        return ["strokeIds": .array(ids.map { .string($0) }), "bounds": rectJSON(bounds), "layerIds": .array(layerIds.map { .string($0) })]
    }

    /// Pre-renders effect paints for `replayStrokes(options)`, including path-mapped effects whose paths change per varied repeat.
    func prepareReplayEffectPaints(_ options: ReplayOptions) async throws {
        let picked = options.strokeIds.compactMap { id in doc.strokes.first(where: { $0.id == id }) }
        guard !picked.isEmpty else { return }
        let repeatCount = Swift.max(1, Swift.min(100, options.repeatCount ?? 1))
        var origin = options.origin
        if origin == nil {
            let b = strokeBounds(picked.flatMap(\.points))
            origin = (b.x + b.width / 2, b.y + b.height / 2)
        }
        let step = variationAffine(options, origin!)
        var paints: [PaintEffectPaint] = []
        var m: Affine = IDENTITY_AFFINE
        for _ in 0..<repeatCount {
            m = [step[0] * m[0] + step[1] * m[2], step[0] * m[1] + step[1] * m[3], step[2] * m[0] + step[3] * m[2], step[2] * m[1] + step[3] * m[3], step[0] * m[4] + step[1] * m[5] + step[4], step[2] * m[4] + step[3] * m[5] + step[5]]
            for s in picked {
                if let e = varyStroke(s, m, pressureScale: options.pressureScale ?? 1).effect { paints.append(e) }
            }
        }
        try await prepareEffectPaints(paints)
    }
}

/// The most strokes one `paintStrokes` call paints.
public let MAX_BATCH_STROKES = 2000
/// The most points, over all its strokes, one `paintStrokes` call takes.
public let MAX_BATCH_POINTS = 200_000

/// One stroke of a `paintStrokes` batch: its samples and what it paints with, if not the batch's.
public struct PaintStrokesItem {
    public var points: [PenPoint]
    /// Default the editor colour, or the tracing image's colour at the first point when it samples colours.
    public var color: String?
    /// Colour or gradient paint for this stroke (wins over `color`).
    public var paint: JSONValue?
    /// Jitter seed (default: a new one).
    public var seed: Int?

    public init(points: [PenPoint], color: String? = nil, paint: JSONValue? = nil, seed: Int? = nil) {
        self.points = points
        self.color = color
        self.paint = paint
        self.seed = seed
    }

    /// From a `paint_strokes` stroke object (already validated against the tool's schema).
    public init(json: JSONValue) {
        let o = json.objectValue ?? [:]
        points = (o["points"]?.arrayValue ?? []).compactMap(PenPoint.init(json:))
        color = o["color"]?.stringValue
        paint = o["paint"]
        seed = o["seed"]?.numberValue.map { Int($0) }
    }
}
