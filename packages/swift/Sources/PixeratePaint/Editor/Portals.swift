import Foundation
import PixerateCore
import PixerateRaster

/*
 * Portal paint (#1011, `portals.ts` and `portal-tools.ts`): two or more portals on the canvas,
 * painted with the portal brush. A stroke that crosses into one portal also comes out of every
 * other portal (an exit) and keeps painting there until the pen lifts. One hop: exits never enter
 * another portal.
 *
 * Exits are stroke copies that open late (`CopyGate`): one closed copy per ordered pair of
 * portals at pen-down, opened at the raw sample where the pen entered the first portal. Only the
 * opened copies are recorded (`RecordedStroke.portalExits`), each with its copy slot, and a replay
 * rebuilds the same slots (`strokeEngineCopies`).
 */

/// At most this many portals per painting.
public let MAX_PORTALS = 6

/// A point of a portal's path (document pixels).
public struct PortalPoint: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }

    var json: JSONValue { ["x": .number(x), "y": .number(y)] }
}

/// A portal: the footprint of one portal brush stroke.
public struct PaintPortal: Equatable, Sendable {
    public var id: String
    /// The stroke's path in document pixels (thinned to about a quarter of the width apart).
    public var points: [PortalPoint]
    /// The brush width in px.
    public var width: Double
    /// The centroid of the path (rounded to 0.001).
    public var center: PortalPoint
    /// First point to last, degrees clockwise (rounded to 0.001); 0 for a path shorter than `width`.
    public var angle: Double

    /// The portal as saved.
    public var json: JSONValue {
        ["id": .string(id), "points": .array(points.map(\.json)), "width": .number(width), "center": center.json, "angle": .number(angle)]
    }
}

/// One exit a stroke opened, as recorded with it.
public struct PortalExit: Equatable, Sendable {
    /// The index into the stroke's points where the exit opens.
    public var from: Int
    /// The exit's copy slot among the stroke's copies (0 is the pen's own path).
    public var slot: Int
    /// Maps the pen's path to the exit.
    public var map: Affine

    var json: JSONValue { ["from": .number(Double(from)), "slot": .number(Double(slot)), "map": .array(map.map { .number($0) })] }
}

private func portalRound3(_ v: Double) -> Double { JS.round(v * 1000) / 1000 }

/// The portal's bounding box, its width included (px).
func portalBounds(_ p: PaintPortal) -> RasterRect {
    var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
    for q in p.points {
        if q.x < x0 { x0 = q.x }
        if q.y < y0 { y0 = q.y }
        if q.x > x1 { x1 = q.x }
        if q.y > y1 { y1 = q.y }
    }
    let r = p.width / 2
    let x = Int((x0 - r).rounded(.down))
    let y = Int((y0 - r).rounded(.down))
    return RasterRect(x: x, y: y, width: Int((x1 + r).rounded(.up)) - x, height: Int((y1 + r).rounded(.up)) - y)
}

/// A portal from a stroke's path and width: the path thinned and the frame worked out.
func makePortal(_ id: String, _ path: [PortalPoint], _ width: Double) throws -> PaintPortal {
    guard let first = path.first, let end = path.last else { throw PaintEditorError("A portal needs at least one point.") }
    if !(width >= 1) { throw PaintEditorError("A portal's width must be at least 1 px (got \(JSONValue.jsNumber(width))).") }
    let step = Swift.max(1, width / 4)
    var points = [first]
    for i in 1..<path.count {
        let last = points[points.count - 1]
        let q = path[i]
        if JS.hypot(q.x - last.x, q.y - last.y) >= step || i == path.count - 1 { points.append(q) }
    }
    var sx = 0.0, sy = 0.0
    for q in path {
        sx += q.x
        sy += q.y
    }
    let dx = end.x - first.x
    let dy = end.y - first.y
    let angle = JS.hypot(dx, dy) < width ? 0 : portalRound3((JS.atan2(dy, dx) * 180) / Double.pi)
    let n = Double(path.count)
    return PaintPortal(id: id, points: points, width: width, center: PortalPoint(x: portalRound3(sx / n), y: portalRound3(sy / n)), angle: angle)
}

/// A portal read from JSON, or nil when it is not one.
func portalFromJSON(_ raw: JSONValue?) -> PaintPortal? {
    guard let r = raw?.objectValue, let id = r["id"]?.stringValue, !id.isEmpty,
          let width = r["width"]?.numberValue, width.isFinite, width >= 1,
          let rawPoints = r["points"]?.arrayValue else { return nil }
    let points: [PortalPoint] = rawPoints.compactMap { q in
        guard let o = q.objectValue, let x = o["x"]?.numberValue, x.isFinite, let y = o["y"]?.numberValue, y.isFinite else { return nil }
        return PortalPoint(x: x, y: y)
    }
    if points.isEmpty { return nil }
    guard let c = r["center"]?.objectValue, let cx = c["x"]?.numberValue, cx.isFinite, let cy = c["y"]?.numberValue, cy.isFinite,
          let angle = r["angle"]?.numberValue, angle.isFinite else { return nil }
    return PaintPortal(id: id, points: points, width: width, center: PortalPoint(x: cx, y: cy), angle: angle)
}

/// Portals read from JSON (unreadable ones and repeated ids dropped, at most `MAX_PORTALS`).
func portalsFromJSON(_ raw: JSONValue?) -> [PaintPortal] {
    guard let arr = raw?.arrayValue else { return [] }
    var out: [PaintPortal] = []
    var ids = Set<String>()
    for r in arr {
        if let p = portalFromJSON(r), !ids.contains(p.id), out.count < MAX_PORTALS {
            ids.insert(p.id)
            out.append(p)
        }
    }
    return out
}

/// The portal moved by (dx, dy) (canvas growth).
func translatePortal(_ p: PaintPortal, _ dx: Double, _ dy: Double) -> PaintPortal {
    var out = p
    out.points = p.points.map { PortalPoint(x: $0.x + dx, y: $0.y + dy) }
    out.center = PortalPoint(x: p.center.x + dx, y: p.center.y + dy)
    return out
}

/// Squared distance from (px, py) to the segment (ax, ay)–(bx, by).
private func pointSegment2(_ px: Double, _ py: Double, _ ax: Double, _ ay: Double, _ bx: Double, _ by: Double) -> Double {
    let vx = bx - ax
    let vy = by - ay
    let len2 = vx * vx + vy * vy
    var t = len2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / len2 : 0
    if t < 0 { t = 0 } else if t > 1 { t = 1 }
    let dx = ax + vx * t - px
    let dy = ay + vy * t - py
    return dx * dx + dy * dy
}

/// Whether segments a–b and c–d cross.
private func segmentsCross(_ ax: Double, _ ay: Double, _ bx: Double, _ by: Double, _ cx: Double, _ cy: Double, _ dx: Double, _ dy: Double) -> Bool {
    let d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    let d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
    let d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
    let d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/// Whether the pen's segment from `a` (nil: the first sample) to `b` comes within `width / 2` of the portal's path.
func segmentTouchesPortal(_ a: PenPoint?, _ b: PenPoint, _ p: PaintPortal) -> Bool {
    let fx = a?.x ?? b.x
    let fy = a?.y ?? b.y
    let r = p.width / 2
    let r2 = r * r
    let bx0 = Swift.min(fx, b.x) - r
    let bx1 = Swift.max(fx, b.x) + r
    let by0 = Swift.min(fy, b.y) - r
    let by1 = Swift.max(fy, b.y) + r
    let pts = p.points
    if pts.count == 1 { return pointSegment2(pts[0].x, pts[0].y, fx, fy, b.x, b.y) <= r2 }
    for i in 1..<pts.count {
        let c = pts[i - 1]
        let d = pts[i]
        if Swift.max(c.x, d.x) < bx0 || Swift.min(c.x, d.x) > bx1 || Swift.max(c.y, d.y) < by0 || Swift.min(c.y, d.y) > by1 { continue }
        if segmentsCross(fx, fy, b.x, b.y, c.x, c.y, d.x, d.y) { return true }
        if pointSegment2(fx, fy, c.x, c.y, d.x, d.y) <= r2 { return true }
        if pointSegment2(b.x, b.y, c.x, c.y, d.x, d.y) <= r2 { return true }
        if pointSegment2(c.x, c.y, fx, fy, b.x, b.y) <= r2 { return true }
        if pointSegment2(d.x, d.y, fx, fy, b.x, b.y) <= r2 { return true }
    }
    return false
}

/// The rigid map from portal `a` to portal `b`: `a`'s centre onto `b`'s, turned by `b.angle − a.angle`.
func portalMap(_ a: PaintPortal, _ b: PaintPortal) -> Affine {
    let (sin, cos) = dsincos(((b.angle - a.angle) * Double.pi) / 180)
    let ax = a.center.x
    let ay = a.center.y
    // `0 - sin`, not `-sin`: no -0 in a saved map.
    return [cos, 0 - sin, sin, cos, b.center.x - (cos * ax - sin * ay), b.center.y - (sin * ax + cos * ay)]
}

/// Ordered pairs of portals (a ≠ b), a first.
func portalPairs(_ count: Int) -> [(Int, Int)] {
    var out: [(Int, Int)] = []
    for a in 0..<count { for b in 0..<count where a != b { out.append((a, b)) } }
    return out
}

/// One exit a live stroke opened: its copy, sample and pair.
struct PortalOpening {
    var copy: Int
    var from: Int
    var entered: Int
    var exit: Int
}

/// Watches a live stroke's raw samples for portal entries (`PaintStrokeSession.push`).
final class PortalWatch {
    let portals: [PaintPortal]
    /// The index of the first exit copy among the stroke's copies.
    let firstCopy: Int
    let pairs: [(Int, Int)]
    private var fired = Set<Int>()
    private var last: PenPoint?
    /// The exits opened so far.
    private(set) var opened: [PortalOpening] = []

    init(_ portals: [PaintPortal], _ firstCopy: Int) {
        self.portals = portals
        self.firstCopy = firstCopy
        pairs = portalPairs(portals.count)
    }

    /// The stroke's closed exit copies' maps, in copy order.
    func maps() -> [Affine] { pairs.map { portalMap(portals[$0.0], portals[$0.1]) } }

    /// Tests sample `index` (the segment from the previous sample); returns the copies it opens.
    func sample(_ p: PenPoint, _ index: Int) -> [(copy: Int, from: Int)] {
        let prev = last
        last = p
        var out: [(copy: Int, from: Int)] = []
        for (a, portal) in portals.enumerated() {
            if fired.contains(a) || !segmentTouchesPortal(prev, p, portal) { continue }
            fired.insert(a)
            for (k, pair) in pairs.enumerated() where pair.0 == a {
                let copy = firstCopy + k
                out.append((copy, index))
                opened.append(PortalOpening(copy: copy, from: index, entered: pair.0, exit: pair.1))
            }
        }
        return out
    }
}

/// A recorded exit read from JSON, or nil.
func portalExitFromJSON(_ raw: JSONValue) -> PortalExit? {
    guard let r = raw.objectValue, let from = r["from"]?.numberValue, let slot = r["slot"]?.numberValue,
          from.isFinite, from == from.rounded(), from >= 0, slot.isFinite, slot == slot.rounded(), slot >= 1,
          let m = r["map"]?.arrayValue, m.count == 6 else { return nil }
    var map: Affine = []
    for v in m {
        guard let n = v.numberValue, n.isFinite else { return nil }
        map.append(n)
    }
    return PortalExit(from: Int(from), slot: Int(slot), map: map)
}

/// Whether strokes of a brush go through portals: everything that walks its copies dab by dab.
func portalTakes(_ brush: PaintBrush) -> Bool {
    switch brush.engine {
    case "dab", "eraser", "mixer", "blender", "smudge", "particle", "bristle", "impasto": return true
    case "wet": return brush.wet.tool != "vortex"
    default: return false
    }
}

/// Line segments that outline a portal for the view: both edges, a circle round each end, and a marker along its angle.
public func portalOutline(_ p: PaintPortal) -> (edges: [(PortalPoint, PortalPoint)], marker: (PortalPoint, PortalPoint)) {
    let r = p.width / 2
    var edges: [(PortalPoint, PortalPoint)] = []
    func circle(_ c: PortalPoint) {
        let n = 20
        for i in 0..<n {
            let a0 = (Double(i) / Double(n)) * Double.pi * 2
            let a1 = (Double(i + 1) / Double(n)) * Double.pi * 2
            edges.append((PortalPoint(x: c.x + Foundation.cos(a0) * r, y: c.y + Foundation.sin(a0) * r), PortalPoint(x: c.x + Foundation.cos(a1) * r, y: c.y + Foundation.sin(a1) * r)))
        }
    }
    let pts = p.points
    circle(pts[0])
    if pts.count > 1 { circle(pts[pts.count - 1]) }
    for i in pts.indices.dropFirst() {
        let a = pts[i - 1]
        let b = pts[i]
        let len = JS.hypot(b.x - a.x, b.y - a.y)
        if !(len > 0) { continue }
        let nx = (-(b.y - a.y) / len) * r
        let ny = ((b.x - a.x) / len) * r
        edges.append((PortalPoint(x: a.x + nx, y: a.y + ny), PortalPoint(x: b.x + nx, y: b.y + ny)))
        edges.append((PortalPoint(x: a.x - nx, y: a.y - ny), PortalPoint(x: b.x - nx, y: b.y - ny)))
    }
    let t = (p.angle * Double.pi) / 180
    return (edges, (p.center, PortalPoint(x: p.center.x + Foundation.cos(t) * r, y: p.center.y + Foundation.sin(t) * r)))
}

/// A portal as stroke results and tools report it.
func portalSummaryJSON(_ p: PaintPortal) -> JSONValue {
    ["id": .string(p.id), "center": p.center.json, "angle": .number(p.angle), "width": .number(p.width), "bounds": portalBounds(p).json]
}

/// A portal as list_portals and remove_portals describe it.
private func describePortal(_ p: PaintPortal) -> JSONValue {
    ["id": .string(p.id), "center": p.center.json, "angle": .number(p.angle), "width": .number(p.width), "bounds": portalBounds(p).json, "points": .array(p.points.map(\.json))]
}

// MARK: - Controller

extension PaintEditorController {
    /// The portals on the canvas, in the order they were painted.
    public func listPortals() -> [PaintPortal] { doc.portals ?? [] }

    /// Removes portals by id (one undo step). Every id is checked before any is removed.
    public func removePortals(_ ids: [String]) throws -> (removed: [String], portals: [PaintPortal]) {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before removing portals.") }
        if ids.isEmpty { throw PaintEditorError("ids is empty; give the portal ids to remove (list_portals lists them), or call clear_portals to remove them all.") }
        let existing = doc.portals ?? []
        for id in ids where !existing.contains(where: { $0.id == id }) {
            throw PaintEditorError(existing.isEmpty ? "Unknown portal \"\(id)\": the painting has no portals." : "Unknown portal \"\(id)\". Call list_portals for the ids.")
        }
        let removed = existing.filter { ids.contains($0.id) }.map(\.id)
        let next = existing.filter { !ids.contains($0.id) }
        commit(removed.count == 1 ? "Remove portal" : "Remove portals", doc.with { $0.portals = next.isEmpty ? nil : next })
        return (removed, next)
    }

    /// Removes every portal (one undo step; nothing when there are none). Returns how many were removed.
    public func clearPortals() throws -> Int {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before removing portals.") }
        let n = doc.portals?.count ?? 0
        if n > 0 { commit("Clear portals", doc.with { $0.portals = nil }) }
        return n
    }
}

/// The handlers of the portal tools (`portal-tools.ts`).
func paintPortalHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_portals"] = { _ in
        let portals = c.listPortals()
        return ["portals": .array(portals.map(describePortal)), "remaining": .number(Double(Swift.max(0, MAX_PORTALS - portals.count)))]
    }
    h["remove_portals"] = { a in
        let x = try RemovePortalsArguments(a)
        let r = try c.removePortals(x.ids)
        return ["removed": .array(r.removed.map { .string($0) }), "portals": .array(r.portals.map(describePortal))]
    }
    h["clear_portals"] = { _ in
        ["removed": .number(Double(try c.clearPortals()))]
    }
    return h
}
