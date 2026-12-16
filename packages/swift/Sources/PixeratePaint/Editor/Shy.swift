import Foundation
import PixerateCore
import PixerateRaster

/**
 * Shy paint (#839, `paint-editor/shy.ts` and the controller's shy section): a stroke laid with a
 * `shy` brush moves away. When a later stroke comes within its `reach` (the pen path of any stroke
 * when it is afraid of the cursor; a mark stroke's paint on its layer when it is afraid of paint),
 * the part of it nearest that stroke bends away by up to `speed` px, falling off smoothly to
 * nothing `falloff` px along, its footprint pixels warped with it in that stroke's undo step, cut so
 * it stays on the canvas. With `recover`, a stroke left alone creeps that fraction of the way home.
 */

/// The engines whose strokes can be shy.
public let SHY_ENGINES = ["dab", "mixer", "particle", "bristle"]
/// At most this many shy strokes are watched on a painting.
public let MAX_SHY = 64
/// At most this many points of a path are measured (evenly picked).
public let SHY_PATH_SAMPLES = 128

/// A brush's shy settings (engine form, every field present).
public struct ShySettings: Equatable, Sendable {
    /// How far away it notices, px from its edge, 4..120.
    public var reach: Double
    /// The most it retreats from one stroke, px, 1..40.
    public var speed: Double
    /// The fraction of the way home it creeps back each time it is left alone, 0..1.
    public var recover: Double
    /// `cursor`, `paint` or `both`.
    public var afraid: String
    /// How far one flinch spreads along the stroke, px from its point nearest the intruder, 8..400.
    public var falloff: Double

    public init(reach: Double = 24, speed: Double = 8, recover: Double = 0, afraid: String = "both", falloff: Double = 48) {
        self.reach = reach
        self.speed = speed
        self.recover = recover
        self.afraid = afraid
        self.falloff = falloff
    }

    public var json: JSONValue { ["reach": .number(reach), "speed": .number(speed), "recover": .number(recover), "afraid": .string(afraid), "falloff": .number(falloff)] }
}

public let DEFAULT_SHY = ShySettings()

private func yRound4(_ v: Double) -> Double { JS.round(v * 10000) / 10000 }
private func yClamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { Swift.min(hi, Swift.max(lo, v)) }

/// Shy settings with every field in range (`base` fills the missing ones).
public func normalizeShy(_ raw: JSONObject, _ base: ShySettings = DEFAULT_SHY) -> ShySettings {
    let a = raw["afraid"]?.stringValue
    return ShySettings(
        reach: yRound4(rangeValue(raw["reach"], 4, 120, base.reach)),
        speed: yRound4(rangeValue(raw["speed"], 1, 40, base.speed)),
        recover: yRound4(rangeValue(raw["recover"], 0, 1, base.recover)),
        afraid: a == "cursor" || a == "paint" || a == "both" ? a! : base.afraid,
        falloff: yRound4(rangeValue(raw["falloff"], 8, 400, base.falloff))
    )
}

func readShy(_ raw: JSONValue?, _ base: ShySettings?) -> ShySettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeShy(r, base ?? DEFAULT_SHY)
}

/// A whole-pixel move.
public struct ShyOffset: Equatable, Sendable {
    public var x: Int
    public var y: Int
    public init(x: Int, y: Int) {
        self.x = x
        self.y = y
    }

    var json: JSONValue { ["x": .number(Double(x)), "y": .number(Double(y))] }
}

/// One watched shy stroke.
public struct ShyEntry: Equatable, Sendable {
    /// `y1`, `y2`, …
    public var id: String
    public var strokeId: String
    public var layerId: String
    /// How far its whole paint sits from where it was laid, whole document px (documents saved before shy paint bent locally).
    public var offset: ShyOffset
    /// How far each part sits from where it was laid on top of `offset`: x, y pairs for the points of `shyShape`, px (1e-4); nil when no part moved.
    public var bend: [Double]? = nil
    /// How many times it has retreated.
    public var retreats: Int

    public var json: JSONObject {
        var o: JSONObject = ["id": .string(id), "strokeId": .string(strokeId), "layerId": .string(layerId), "offset": offset.json, "retreats": .number(Double(retreats))]
        if let bend { o["bend"] = .array(bend.map { .number($0) }) }
        return o
    }
}

/// The shy strokes a painting watches.
public struct ShyState: Equatable, Sendable {
    public var next: Int
    public var entries: [ShyEntry]

    public var json: JSONValue { ["next": .number(Double(next)), "entries": .array(entries.map { .object($0.json) })] }
}

private func isWhole(_ v: Double?) -> Bool { v != nil && v! == v!.rounded() }

/// Shy state read from JSON, or nil when it is not one.
public func shyStateFromJSON(_ raw: JSONValue) -> ShyState? {
    guard let o = raw.objectValue, let next = o["next"]?.finite, next == next.rounded(), next >= 1, let list = o["entries"]?.arrayValue else { return nil }
    var entries: [ShyEntry] = []
    for r in list {
        guard entries.count < MAX_SHY, let e = r.objectValue, let id = e["id"]?.stringValue, let sid = e["strokeId"]?.stringValue, let lid = e["layerId"]?.stringValue,
              let off = e["offset"]?.objectValue, let x = off["x"]?.finite, let y = off["y"]?.finite, isWhole(x), isWhole(y),
              let ret = e["retreats"]?.finite, isWhole(ret), ret >= 0 else { continue }
        var bend: [Double]? = nil
        if let raw = e["bend"]?.arrayValue, raw.count >= 2, raw.count <= SHY_PATH_SAMPLES * 2, raw.count % 2 == 0 {
            let vals = raw.compactMap(\.finite)
            if vals.count == raw.count { bend = vals.map(yRound4) }
        }
        entries.append(ShyEntry(id: id, strokeId: sid, layerId: lid, offset: ShyOffset(x: Int(x), y: Int(y)), bend: bend, retreats: Int(ret)))
    }
    return ShyState(next: Int(next), entries: entries)
}

/// Up to `SHY_PATH_SAMPLES` points of `points`, evenly picked, moved by `offset`.
public func shyPath(_ points: [PenPoint], _ offset: ShyOffset = ShyOffset(x: 0, y: 0)) -> [Point2] {
    let n = points.count
    let ox = Double(offset.x)
    let oy = Double(offset.y)
    if n <= SHY_PATH_SAMPLES { return points.map { Point2(x: $0.x + ox, y: $0.y + oy) } }
    return (0 ..< SHY_PATH_SAMPLES).map { i in
        let p = points[Int(JS.round(Double(i * (n - 1)) / Double(SHY_PATH_SAMPLES - 1)))]
        return Point2(x: p.x + ox, y: p.y + oy)
    }
}

/// The most spacing between the points of a shy stroke's shape, px.
public let SHY_SPACING = 4.0

/// A shy stroke's shape as laid: its pen path resampled evenly along its length (`shyShape` in `shy.ts`).
public func shyShape(_ points: [PenPoint]) -> [Point2] {
    let n = points.count
    if n == 0 { return [] }
    var cum = [0.0]
    if n > 1 {
        for i in 1 ..< n {
            let dx = points[i].x - points[i - 1].x
            let dy = points[i].y - points[i - 1].y
            cum.append(cum[i - 1] + (dx * dx + dy * dy).squareRoot())
        }
    }
    let len = cum[n - 1]
    if !(len > 0) { return [Point2(x: points[0].x, y: points[0].y)] }
    let count = Swift.min(SHY_PATH_SAMPLES, Swift.max(2, Int(JS.ceil(len / SHY_SPACING)) + 1))
    var out: [Point2] = []
    out.reserveCapacity(count)
    var j = 1
    for i in 0 ..< count {
        let d = i == count - 1 ? len : (len * Double(i)) / Double(count - 1)
        while j < n - 1 && cum[j] < d { j += 1 }
        let a = points[j - 1]
        let b = points[j]
        let seg = cum[j] - cum[j - 1]
        let t = seg > 0 ? yClamp((d - cum[j - 1]) / seg, 0, 1) : 0
        out.append(Point2(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t))
    }
    return out
}

/// Where a watched stroke's shape sits now: `shape` moved by the entry's offset and bend.
public func shyEntryShape(_ shape: [Point2], _ e: ShyEntry) -> [Point2] {
    let bend = e.bend.flatMap { $0.count == shape.count * 2 ? $0 : nil }
    let ox = Double(e.offset.x)
    let oy = Double(e.offset.y)
    return shape.enumerated().map { i, p in Point2(x: p.x + ox + (bend?[i * 2] ?? 0), y: p.y + oy + (bend?[i * 2 + 1] ?? 0)) }
}

/// The bend that puts `shape` at `now` on top of `offset`, or nil when nothing moved beyond it.
public func shyBendOf(_ shape: [Point2], _ now: [Point2], _ offset: ShyOffset) -> [Double]? {
    var bend: [Double] = []
    var any = false
    for i in shape.indices {
        let bx = yRound4(now[i].x - shape[i].x - Double(offset.x)) + 0
        let by = yRound4(now[i].y - shape[i].y - Double(offset.y)) + 0
        if bx != 0 || by != 0 { any = true }
        bend.append(bx)
        bend.append(by)
    }
    return any ? bend : nil
}

/// The part of `now` that moved furthest from `shape`: its move rounded to whole px.
public func shyPeak(_ shape: [Point2], _ now: [Point2]) -> ShyOffset {
    var bx = 0.0
    var by = 0.0
    var most = 0.0
    for i in shape.indices {
        let dx = now[i].x - shape[i].x
        let dy = now[i].y - shape[i].y
        let m = dx * dx + dy * dy
        if m > most {
            most = m
            bx = dx
            by = dy
        }
    }
    return ShyOffset(x: Int(JS.round(bx)), y: Int(JS.round(by)))
}

/// How much of a flinch reaches `p`: 1 at `at`, falling smoothly to 0 at `radius` px.
public func shyFalloff(_ p: Point2, _ at: Point2, _ radius: Double) -> Double {
    let dx = p.x - at.x
    let dy = p.y - at.y
    let r2 = radius * radius
    let d2 = dx * dx + dy * dy
    if d2 >= r2 { return 0 }
    let t = 1 - d2 / r2
    return t * t
}

/// The radius a flinch of `move` spreads over on `shape` (`shyBendRadius` in `shy.ts`).
public func shyBendRadius(_ falloff: Double, _ move: ShyOffset, _ shape: [Point2]) -> Double {
    var gap = 0.0
    if shape.count > 1 {
        for i in 1 ..< shape.count {
            let dx = shape[i].x - shape[i - 1].x
            let dy = shape[i].y - shape[i - 1].y
            gap = Swift.max(gap, (dx * dx + dy * dy).squareRoot())
        }
    }
    let mx = Double(move.x)
    let my = Double(move.y)
    return Swift.max(falloff, 2 * (mx * mx + my * my).squareRoot(), 2 * gap)
}

/// The points of `shape` a flinch at `at` reaches.
public func shyReached(_ shape: [Point2], _ at: Point2, _ radius: Double) -> [Point2] {
    shape.filter { shyFalloff($0, at, radius) > 0 }
}

/// `shape` after a flinch of `move` at `at`.
public func shyBend(_ shape: [Point2], _ at: Point2, _ move: ShyOffset, _ radius: Double) -> [Point2] {
    let mx = Double(move.x)
    let my = Double(move.y)
    return shape.map { p in
        let w = shyFalloff(p, at, radius)
        return w > 0 ? Point2(x: p.x + mx * w, y: p.y + my * w) : p
    }
}

/// Where the paint at `q` comes from after a flinch of `move` at `at` (`shyBendSource` in `shy.ts`).
public func shyBendSource(_ q: Point2, _ at: Point2, _ move: ShyOffset, _ radius: Double) -> Point2 {
    let mx = Double(move.x)
    let my = Double(move.y)
    var w = shyFalloff(q, at, radius)
    for _ in 0 ..< 3 { w = shyFalloff(Point2(x: q.x - mx * w, y: q.y - my * w), at, radius) }
    return Point2(x: mx * w, y: my * w)
}

/// Where the paint at `q` comes from when the shape's points moved from `from` to `to` (`shyBlendSource` in `shy.ts`).
public func shyBlendSource(_ q: Point2, _ from: [Point2], _ to: [Point2]) -> Point2 {
    var sx = 0.0
    var sy = 0.0
    var sw = 0.0
    for i in to.indices {
        let dx = q.x - to[i].x
        let dy = q.y - to[i].y
        let d = dx * dx + dy * dy + 1
        let w = 1 / (d * d)
        sx += (to[i].x - from[i].x) * w
        sy += (to[i].y - from[i].y) * w
        sw += w
    }
    return sw > 0 ? Point2(x: sx / sw, y: sy / sw) : Point2(x: 0, y: 0)
}

private func closestOnSegment(_ p: Point2, _ a: Point2, _ b: Point2) -> Point2 {
    let dx = b.x - a.x
    let dy = b.y - a.y
    let len2 = dx * dx + dy * dy
    let t = len2 > 0 ? yClamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0
    return Point2(x: a.x + t * dx, y: a.y + t * dy)
}

private func toPath(_ p: Point2, _ path: [Point2]) -> (d: Double, at: Point2) {
    if path.count == 1 { return (JS.hypot(p.x - path[0].x, p.y - path[0].y), path[0]) }
    var best = (d: Double.infinity, at: path[0])
    for i in 1 ..< path.count {
        let q = closestOnSegment(p, path[i - 1], path[i])
        let d = JS.hypot(p.x - q.x, p.y - q.y)
        if d < best.d { best = (d, q) }
    }
    return best
}

private func segmentsCross(_ a: Point2, _ b: Point2, _ c: Point2, _ d: Point2) -> Point2? {
    let rx = b.x - a.x
    let ry = b.y - a.y
    let sx = d.x - c.x
    let sy = d.y - c.y
    let den = rx * sy - ry * sx
    if den == 0 { return nil }
    let t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den
    let u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? Point2(x: a.x + t * rx, y: a.y + t * ry) : nil
}

/// How close two paths come: the distance and the closest pair (`from` on the intruder, `to` on the shy path).
public func shyNearest(_ intruder: [Point2], _ shy: [Point2]) -> (d: Double, from: Point2, to: Point2) {
    var best = (d: Double.infinity, from: intruder[0], to: shy[0])
    for p in intruder {
        let r = toPath(p, shy)
        if r.d < best.d { best = (r.d, p, r.at) }
    }
    for q in shy {
        let r = toPath(q, intruder)
        if r.d < best.d { best = (r.d, r.at, q) }
    }
    if intruder.count > 1 && shy.count > 1 {
        for i in 1 ..< intruder.count {
            for j in 1 ..< shy.count {
                if let hit = segmentsCross(intruder[i - 1], intruder[i], shy[j - 1], shy[j]) { return (0, hit, hit) }
            }
        }
    }
    return best
}

/// The mean of a path's points.
public func shyCentroid(_ path: [Point2]) -> Point2 {
    var x = 0.0
    var y = 0.0
    for p in path {
        x += p.x
        y += p.y
    }
    return Point2(x: x / Double(path.count), y: y / Double(path.count))
}

/// The bounds of a path widened by `radius`, whole px.
public func shyBounds(_ path: [Point2], _ radius: Double) -> RasterRect {
    var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
    for p in path {
        x0 = Swift.min(x0, p.x)
        y0 = Swift.min(y0, p.y)
        x1 = Swift.max(x1, p.x)
        y1 = Swift.max(y1, p.y)
    }
    let x = Int(JS.floor(x0 - radius))
    let y = Int(JS.floor(y0 - radius))
    return RasterRect(x: x, y: y, width: Int(JS.ceil(x1 + radius)) - x, height: Int(JS.ceil(y1 + radius)) - y)
}

/// The whole-pixel move of a retreat (`shyRetreat` in `shy.ts`).
public func shyRetreat(_ s: ShySettings, _ gap: Double, _ from: Point2, _ to: Point2, _ centre: Point2) -> ShyOffset {
    var dx = to.x - from.x
    var dy = to.y - from.y
    if JS.hypot(dx, dy) < 1e-6 {
        dx = centre.x - from.x
        dy = centre.y - from.y
    }
    let len = JS.hypot(dx, dy)
    if len < 1e-6 {
        dx = 1
        dy = 0
    } else {
        dx /= len
        dy /= len
    }
    let amount = Swift.max(1, s.speed * (1 - yClamp(gap, 0, s.reach) / s.reach))
    return ShyOffset(x: Int(JS.round(dx * amount)), y: Int(JS.round(dy * amount)))
}

/// `move` cut so that `bounds` moved by it stays on a `width` × `height` canvas, each axis on its own.
public func shyClampMove(_ bounds: RasterRect, _ move: ShyOffset, _ width: Int, _ height: Int) -> ShyOffset {
    func axis(_ lo: Int, _ size: Int, _ d: Int, _ max: Int) -> Int {
        if d < 0 { return Swift.max(d, Swift.min(0, -lo)) }
        if d > 0 { return Swift.min(d, Swift.max(0, max - (lo + size))) }
        return 0
    }
    return ShyOffset(x: axis(bounds.x, bounds.width, move.x, width), y: axis(bounds.y, bounds.height, move.y, height))
}

/// `surface` with the stroke's footprint warped from `before` to `after` (`warpShyFootprint` in `shy.ts`): the surface and the document px it changed.
public func warpShyFootprint(_ surface: TiledSurface, _ before: [Point2], _ after: [Point2], _ radius: Double, _ source: (Double, Double) -> Point2, _ maxShift: Double, _ layerOffset: LayerOffset) -> (surface: TiledSurface, area: RasterRect?) {
    let a = shyBounds(before, radius)
    let b = shyBounds(after, radius)
    let x0 = Swift.min(a.x, b.x)
    let y0 = Swift.min(a.y, b.y)
    let box = RasterRect(x: x0, y: y0, width: Swift.max(a.x + a.width, b.x + b.width) - x0, height: Swift.max(a.y + a.height, b.y + b.height) - y0)
    let pad = Int(JS.ceil(maxShift)) + 1
    let local = RasterRect(x: box.x - layerOffset.x, y: box.y - layerOffset.y, width: box.width, height: box.height)
    let src = RasterRect(x: local.x - pad, y: local.y - pad, width: box.width + pad * 2, height: box.height + pad * 2)
    let from = readRegion(surface, src)
    var out = readRegion(surface, local)
    let r2 = radius * radius
    func inside(_ pts: [Point2], _ x: Double, _ y: Double) -> Bool {
        func near(_ px: Double, _ py: Double) -> Bool { (x - px) * (x - px) + (y - py) * (y - py) <= r2 }
        if pts.count == 1 { return near(pts[0].x, pts[0].y) }
        for i in 1 ..< pts.count {
            let q = closestOnSegment(Point2(x: x, y: y), pts[i - 1], pts[i])
            if near(q.x, q.y) { return true }
        }
        return false
    }
    var ax0 = Int.max, ay0 = Int.max, ax1 = Int.min, ay1 = Int.min
    for j in 0 ..< box.height {
        for i in 0 ..< box.width {
            let x = Double(box.x + i) + 0.5
            let y = Double(box.y + j) + 0.5
            let d = source(x, y)
            let sx = Int(JS.round(d.x))
            let sy = Int(JS.round(d.y))
            if sx == 0 && sy == 0 { continue }
            if !inside(after, x, y) && !inside(before, x, y) { continue }
            let fi = Swift.min(Swift.max(i - sx + pad, 0), src.width - 1)
            let fj = Swift.min(Swift.max(j - sy + pad, 0), src.height - 1)
            let k = (j * box.width + i) * 4
            let f = (fj * src.width + fi) * 4
            var changed = false
            for c in 0 ..< 4 where out[k + c] != from[f + c] {
                out[k + c] = from[f + c]
                changed = true
            }
            if changed {
                ax0 = Swift.min(ax0, box.x + i)
                ay0 = Swift.min(ay0, box.y + j)
                ax1 = Swift.max(ax1, box.x + i + 1)
                ay1 = Swift.max(ay1, box.y + j + 1)
            }
        }
    }
    if ax0 == Int.max { return (surface, nil) }
    return (writeRegion(surface, local, out), RasterRect(x: ax0, y: ay0, width: ax1 - ax0, height: ay1 - ay0))
}

/// A shy stroke's move in one step, as the stroke result reports it.
public struct ShyMove: Equatable, Sendable {
    public var id: String
    public var strokeId: String
    /// `retreat` or `recover`.
    public var kind: String
    /// The whole-px move of the part that moved most this step.
    public var moved: ShyOffset
    /// The furthest any part now sits from where it was laid, whole px.
    public var offset: ShyOffset
    /// The stroke that scared it (a retreat).
    public var from: String?
    /// Where it flinched from, px (a retreat).
    public var at: ShyOffset? = nil
    /// The document px whose paint changed.
    public var area: RasterRect? = nil
    /// The canvas edge held it.
    public var cornered: Bool

    public var json: JSONValue {
        var o: JSONObject = ["id": .string(id), "strokeId": .string(strokeId), "kind": .string(kind), "moved": moved.json, "offset": offset.json]
        if let from { o["from"] = .string(from) }
        if let at { o["at"] = at.json }
        if let area { o["area"] = area.json }
        if cornered { o["cornered"] = .bool(true) }
        return .object(o)
    }
}

func shyMovesJSON(_ moves: [ShyMove]) -> JSONValue { .array(moves.map(\.json)) }

// MARK: - Controller

extension PaintEditorController {
    /// The radius of a shy stroke's footprint: half its tip and a margin for soft edges.
    func shyRadius(_ stroke: RecordedStroke) -> Double { JS.ceil(stroke.brush.tip.size / 2) + 2 }

    /**
     * `next` with its shy strokes answering one undo step from `base` (`withShy` in `controller.ts`):
     * shy strokes a stroke of this step came within reach of retreat; ones left alone creep back by
     * their `recover`; new shy strokes start being watched; ones whose layer was cleared or deleted,
     * or whose stroke is gone, stop. Sets `lastShyMoves`.
     */
    func withShy(_ label: String, _ next: PaintDocumentState, base: PaintDocumentState) -> PaintDocumentState {
        lastShyMoves = []
        let state = next.shy
        let known = Set(base.strokes.map(\.id))
        let born = next.strokes.filter { !known.contains($0.id) }
        if (state?.entries.isEmpty ?? true) && !born.contains(where: { $0.brush.shy != nil }) { return next }
        var strokes: [String: RecordedStroke] = [:]
        for s in next.strokes { strokes[s.id] = s }
        var layers = next.layers
        var idNext = state?.next ?? 1
        var entries: [ShyEntry] = []
        var moves: [ShyMove] = []
        func tool(_ s: RecordedStroke) -> Bool { s.brush.engine == "eraser" || s.brush.engine == "blender" || s.brush.engine == "smudge" }
        for e in state?.entries ?? [] {
            guard let stroke = strokes[e.strokeId], let s = stroke.brush.shy, let layer = findLayer(layers, e.layerId)?.layer, layer.isPixel else { continue }
            if label == "Clear layer", let old = findLayer(base.layers, e.layerId)?.layer, old.isPixel, old.pixelSurface !== layer.pixelSurface { continue }
            let intruders = born.filter { $0.id != e.strokeId }
            if intruders.isEmpty || isLayerLocked(layer.locks, .pixels) {
                entries.append(e)
                continue
            }
            let laid = shyShape(stroke.points)
            let path = shyEntryShape(laid, e)
            let radius = shyRadius(stroke)
            var near: (gap: Double, from: Point2, to: Point2, by: String)? = nil
            for b in intruders {
                let paint = s.afraid != "cursor" && b.layerId == e.layerId && !tool(b)
                if s.afraid == "paint" && !paint { continue }
                let n = shyNearest(shyPath(b.points), path)
                let gap = n.d - radius - (paint ? b.brush.tip.size / 2 : 0)
                if gap < s.reach && (near == nil || gap < near!.gap) { near = (gap, n.from, n.to, b.id) }
            }
            // A retreat bends the part nearest the intruder away; a creep back moves each part that fraction of its own way home.
            let after: [Point2]
            let source: (Double, Double) -> Point2
            var shift = 0.0
            let moved: ShyOffset
            if let near {
                let at = near.to
                var move = shyRetreat(s, near.gap, near.from, near.to, shyCentroid(path))
                let reachR = shyBendRadius(s.falloff, move, path)
                move = shyClampMove(shyBounds(shyReached(path, at, reachR), radius), move, next.canvas.width, next.canvas.height)
                let bendR = shyBendRadius(s.falloff, move, path)
                after = shyBend(path, at, move, bendR)
                let m = move
                source = { x, y in shyBendSource(Point2(x: x, y: y), at, m, bendR) }
                shift = Double(Swift.max(abs(move.x), abs(move.y)))
                moved = move
            } else if s.recover > 0 && path.indices.contains(where: { path[$0].x != laid[$0].x || path[$0].y != laid[$0].y }) {
                after = path.indices.map { i in
                    let p = path[i]
                    let dx = p.x - laid[i].x
                    let dy = p.y - laid[i].y
                    let m = (dx * dx + dy * dy).squareRoot()
                    if !(m > 0) { return p }
                    let k = Swift.min(m, Swift.max(1, m * s.recover)) / m
                    return Point2(x: p.x - dx * k, y: p.y - dy * k)
                }
                let before = path
                let home = after
                source = { x, y in shyBlendSource(Point2(x: x, y: y), before, home) }
                for i in path.indices { shift = Swift.max(shift, abs(path[i].x - after[i].x), abs(path[i].y - after[i].y)) }
                moved = shyPeak(path, after)
            } else {
                entries.append(e)
                continue
            }
            let warped: (surface: TiledSurface, area: RasterRect?) = near != nil && moved.x == 0 && moved.y == 0 ? (layer.pixelSurface, nil) : warpShyFootprint(layer.pixelSurface, path, after, radius, source, shift, layer.pixelOffset)
            if warped.surface !== layer.pixelSurface { layers = mapLayer(layers, e.layerId) { $0.withSurface(warped.surface) } }
            var updated = e
            updated.bend = shyBendOf(laid, after, e.offset)
            if near != nil { updated.retreats += 1 }
            entries.append(updated)
            let at = near.map { ShyOffset(x: Int(JS.round($0.to.x)), y: Int(JS.round($0.to.y))) }
            moves.append(ShyMove(id: e.id, strokeId: e.strokeId, kind: near != nil ? "retreat" : "recover", moved: moved, offset: shyPeak(laid, shyEntryShape(laid, updated)), from: near?.by, at: at, area: warped.area, cornered: near != nil && moved.x == 0 && moved.y == 0))
        }
        for s in born {
            guard s.brush.shy != nil, entries.count < MAX_SHY, let l = findLayer(layers, s.layerId)?.layer, l.isPixel else { continue }
            entries.append(ShyEntry(id: "y\(idNext)", strokeId: s.id, layerId: s.layerId, offset: ShyOffset(x: 0, y: 0), retreats: 0))
            idNext += 1
        }
        lastShyMoves = moves
        let updated = ShyState(next: idNext, entries: entries)
        if moves.isEmpty, let state, state == updated { return next }
        return next.with {
            $0.layers = layers
            $0.shy = updated
        }
    }

    /// The shy strokes the painting watches (`list_shy`).
    public func listShy() -> JSONObject {
        let list: [JSONValue] = (doc.shy?.entries ?? []).map { e in
            let stroke = doc.strokes.first(where: { $0.id == e.strokeId })
            var o = e.json
            o["bend"] = nil
            o["offset"] = shyFurthest(e).json
            o["bounds"] = stroke.map { shyBounds(shyEntryShape(shyShape($0.points), e), shyRadius($0)).json } ?? .null
            o["reach"] = stroke?.brush.shy.map { .number($0.reach) } ?? .null
            o["afraid"] = stroke?.brush.shy.map { .string($0.afraid) } ?? .null
            o["falloff"] = stroke?.brush.shy.map { .number($0.falloff) } ?? .null
            return .object(o)
        }
        return ["shy": .array(list)]
    }

    /// The furthest any part of a watched stroke sits from where it was laid, whole px (its offset when its stroke is gone).
    public func shyFurthest(_ e: ShyEntry) -> ShyOffset {
        guard let stroke = doc.strokes.first(where: { $0.id == e.strokeId }) else { return e.offset }
        let laid = shyShape(stroke.points)
        return shyPeak(laid, shyEntryShape(laid, e))
    }

    /// The watched shy strokes (nil before any was laid).
    public var shyState: ShyState? { doc.shy }

    /// Calms shy strokes (these ids, or all) so later strokes no longer move them. One undo step when any were calmed.
    @discardableResult
    public func calmShy(ids: [String]? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before calming shy paint.") }
        let entries = doc.shy?.entries ?? []
        if let ids {
            if ids.isEmpty { throw PaintEditorError("ids is empty; give shy ids from list_shy, or leave ids out to calm all.") }
            for id in ids where !entries.contains(where: { $0.id == id }) {
                throw PaintEditorError(entries.isEmpty ? "Unknown shy id \"\(id)\": the painting has no shy paint." : "Unknown shy id \"\(id)\". Call list_shy for the ids.")
            }
        }
        let calmed = entries.filter { ids == nil || ids!.contains($0.id) }
        guard var state = doc.shy, !calmed.isEmpty else { return ["calmed": .array([]), "remaining": .number(Double(entries.count))] }
        let names = Set(calmed.map(\.id))
        state.entries = entries.filter { !names.contains($0.id) }
        commit(calmed.count == 1 ? "Calm shy paint" : "Calm shy paints", doc.with { $0.shy = state })
        return ["calmed": .array(calmed.map { .string($0.id) }), "remaining": .number(Double(state.entries.count))]
    }
}

/// The handlers of the shy tools (`shy-tools.ts`).
func paintShyHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_shy"] = { _ in .object(c.listShy()) }
    h["calm_shy"] = { a in
        let x = try CalmShyArguments(a)
        return .object(try c.calmShy(ids: x.ids))
    }
    return h
}
