import Foundation
import PixerateCore
import PixerateRaster

/**
 * Marbling (suminagashi, #1084): ink floating on a bath (`paint-editor/marbling.ts`).
 *
 * A bath is a ground colour and a list of operations, each a smooth map of the water's surface:
 * - `drop`: ink of `color` and radius `r` dropped at (x, y). It pushes everything around it outward,
 *   keeping area: P' = C + (P − C)·√(1 + r²/|P − C|²).
 * - `line`: a comb tooth drawn straight across the whole bath through (x, y) in unit direction
 *   (dx, dy). It drags paint by `z` along the line, less the further away: z·c/(d + c) at distance d.
 * - `drag`: one short step of a stylus at (x, y), moving paint by `z` in unit direction (dx, dy)
 *   within reach `c`, falling off as (1 − (ρ/c)²)².
 *
 * Each drop is kept as an outline that every later operation moves forward, adding points where the
 * ink stretches; the bath is drawn by filling the outlines, newest on top. Everything is plain double
 * maths in the TS core's order, so the pixels match it.
 */

/// One operation on a marbling bath, oldest first in `MarblingBath.ops`.
public struct MarblingOp: Equatable, Sendable {
    public enum Kind: String, Sendable { case drop, line, drag }
    public var kind: Kind
    public var x: Double
    public var y: Double
    /// Drops: the radius the ink spreads to.
    public var r: Double = 0
    /// Drops: the ink colour (#rrggbb, lower case).
    public var color: String = ""
    /// Lines and drags: unit direction.
    public var dx: Double = 0
    public var dy: Double = 0
    /// Lines and drags: how far the paint moves.
    public var z: Double = 0
    /// Lines: the distance at which the pull halves; drags: the reach.
    public var c: Double = 0

    public static func drop(x: Double, y: Double, r: Double, color: String) -> MarblingOp {
        MarblingOp(kind: .drop, x: x, y: y, r: r, color: color)
    }

    public static func move(_ kind: Kind, x: Double, y: Double, dx: Double, dy: Double, z: Double, c: Double) -> MarblingOp {
        MarblingOp(kind: kind, x: x, y: y, dx: dx, dy: dy, z: z, c: c)
    }

    public var json: JSONValue {
        if kind == .drop { return ["kind": "drop", "x": .number(x), "y": .number(y), "r": .number(r), "color": .string(color)] }
        return ["kind": .string(kind.rawValue), "x": .number(x), "y": .number(y), "dx": .number(dx), "dy": .number(dy), "z": .number(z), "c": .number(c)]
    }
}

/**
 * A marbling bath on a layer: its ground colour and the operations so far, oldest first. A class:
 * the editor knows a bath by identity (which surface it last drew, and its cached outlines), as the
 * TS core's `WeakMap` does.
 */
public final class MarblingBath: @unchecked Sendable {
    public let ground: String
    public let ops: [MarblingOp]
    /// The surface (and layer offset) the bath was last drawn into (`marblingDrawn`).
    var drawn: (surface: TiledSurface, x: Int, y: Int)?

    public init(ground: String, ops: [MarblingOp]) {
        self.ground = ground
        self.ops = ops
    }

    public var json: JSONValue { ["ground": .string(ground), "ops": .array(ops.map(\.json))] }
}

/// A bath as the marbling tools report it.
public struct MarblingBathInfo: Equatable, Sendable {
    public var layerId: String
    public var ground: String
    /// All operations so far.
    public var operations: Int
    public var drops: Int
    /// Straight comb teeth (`comb_marbling`, patterns).
    public var combLines: Int
    /// Stylus and comb steps along paths (`drag_marbling`, marbling brushes).
    public var dragSteps: Int
    /// The inks dropped, most first.
    public var inks: [(color: String, drops: Int)]
    /// False when another edit changed the layer since the bath was drawn.
    public var inSync: Bool

    public static func == (a: MarblingBathInfo, b: MarblingBathInfo) -> Bool {
        a.layerId == b.layerId && a.ground == b.ground && a.operations == b.operations && a.drops == b.drops && a.combLines == b.combLines && a.dragSteps == b.dragSteps
            && a.inks.map(\.color) == b.inks.map(\.color) && a.inks.map(\.drops) == b.inks.map(\.drops) && a.inSync == b.inSync
    }

    public var json: JSONObject {
        [
            "layerId": .string(layerId), "ground": .string(ground), "operations": .number(Double(operations)), "drops": .number(Double(drops)),
            "combLines": .number(Double(combLines)), "dragSteps": .number(Double(dragSteps)),
            "inks": .array(inks.map { ["color": .string($0.color), "drops": .number(Double($0.drops))] }), "inSync": .bool(inSync),
        ]
    }
}

/// At most this many operations in one bath: print it (`print_marbling`) to start again.
public let MAX_MARBLING_OPS = 4000
/// The largest stylus step, as a fraction of its reach.
public let MARBLING_DRAG_STEP = 0.3
/// The default ground (bath) colour: warm paper white.
public let DEFAULT_MARBLING_GROUND = "#f4efe4"

private func marblingHexRgb(_ hex: String) -> (Double, Double, Double) {
    let n = Int(hex.dropFirst(), radix: 16) ?? 0
    return (Double((n >> 16) & 255), Double((n >> 8) & 255), Double(n & 255))
}

/// Rounds to 1e-6 so saved baths and recorded results stay short and identical everywhere.
public func roundMarbling(_ v: Double) -> Double {
    JS.round(v * 1e6) / 1e6
}

private func marblingFinite(_ v: JSONValue?, _ what: String) throws -> Double {
    guard let n = v?.numberValue, n.isFinite else { throw PaintEditorError("\(what) must be a finite number.") }
    return n
}

/// Checks one operation as read from a saved bath (`readMarblingOp`).
public func readMarblingOp(_ raw: JSONValue) throws -> MarblingOp {
    guard let o = raw.objectValue else { throw PaintEditorError("a marbling operation must be an object") }
    let kind = o["kind"]?.stringValue
    if kind == "drop" {
        let r = try marblingFinite(o["r"], "r")
        if r <= 0 { throw PaintEditorError("a drop radius must be more than 0") }
        guard let color = o["color"]?.stringValue, isHexColor(color) else { throw PaintEditorError("a drop colour must be #rrggbb") }
        return .drop(x: try marblingFinite(o["x"], "x"), y: try marblingFinite(o["y"], "y"), r: r, color: color.lowercased())
    }
    if kind == "line" || kind == "drag" {
        let dx = try marblingFinite(o["dx"], "dx")
        let dy = try marblingFinite(o["dy"], "dy")
        let len = JS.hypot(dx, dy)
        if Swift.abs(len - 1) > 1e-3 { throw PaintEditorError("a marbling direction must be a unit vector") }
        let c = try marblingFinite(o["c"], "c")
        if c <= 0 { throw PaintEditorError("a marbling reach must be more than 0") }
        let z = try marblingFinite(o["z"], "z")
        if kind == "drag" && Swift.abs(z) > MARBLING_DRAG_STEP * c + 1e-6 { throw PaintEditorError("a drag step is longer than its reach allows") }
        return .move(kind == "line" ? .line : .drag, x: try marblingFinite(o["x"], "x"), y: try marblingFinite(o["y"], "y"), dx: dx, dy: dy, z: z, c: c)
    }
    throw PaintEditorError("unknown marbling operation \(o["kind"].map { $0.stringified() } ?? "undefined")")
}

/// A saved bath (`ext.marbling[layerId]`), checked (`marblingBathFromJSON`).
public func marblingBathFromJSON(_ raw: JSONValue) throws -> MarblingBath {
    guard let o = raw.objectValue else { throw PaintEditorError("not a saved marbling bath") }
    guard let ground = o["ground"]?.stringValue, isHexColor(ground) else { throw PaintEditorError("the bath ground must be #rrggbb") }
    guard let ops = o["ops"]?.arrayValue, ops.count <= MAX_MARBLING_OPS else { throw PaintEditorError("the bath operations must be a list of at most \(MAX_MARBLING_OPS)") }
    return MarblingBath(ground: ground.lowercased(), ops: try ops.map(readMarblingOp))
}

/// The ink drops in a bath, as `(color, drops)`, most first.
public func marblingInks(_ bath: MarblingBath) -> [(color: String, drops: Int)] {
    var counts = OrderedMap<String, Int>()
    for op in bath.ops where op.kind == .drop { counts.set(op.color, (counts.get(op.color) ?? 0) + 1) }
    return counts.map { (color: $0.key, drops: $0.value) }.sorted { a, b in a.drops != b.drops ? a.drops > b.drops : a.color < b.color }
}

// MARK: - Building operations

/// A drop of ink.
public func marblingDrop(_ x: Double, _ y: Double, _ r: Double, _ color: String) -> MarblingOp {
    .drop(x: roundMarbling(x), y: roundMarbling(y), r: roundMarbling(r), color: color.lowercased())
}

/// The teeth of a straight comb pass from `from` to `to` (`marblingCombLines`).
public func marblingCombLines(_ from: Point2, _ to: Point2, _ tines: Int, _ spacing: Double, _ strength: Double, _ sharpness: Double) -> [MarblingOp] {
    let vx = to.x - from.x
    let vy = to.y - from.y
    let len = JS.hypot(vx, vy)
    if len < 1e-9 { return [] }
    let dx = vx / len
    let dy = vy / len
    var out: [MarblingOp] = []
    for i in 0..<Swift.max(0, tines) {
        let off = (Double(i) - Double(tines - 1) / 2) * spacing
        out.append(.move(.line, x: roundMarbling(from.x - dy * off), y: roundMarbling(from.y + dx * off), dx: roundMarbling(dx), dy: roundMarbling(dy), z: roundMarbling(len * strength), c: roundMarbling(sharpness)))
    }
    return out
}

/// The drag steps of a stylus or comb drawn along `points` (`marblingDragSteps`).
public func marblingDragSteps(_ points: [Point2], _ tines: Int, _ spacing: Double, _ reach: Double, _ strength: Double) -> [MarblingOp] {
    var out: [MarblingOp] = []
    let maxStep = MARBLING_DRAG_STEP * reach
    if points.count < 2 { return out }
    for i in 1..<points.count {
        let a = points[i - 1]
        let b = points[i]
        let vx = b.x - a.x
        let vy = b.y - a.y
        let len = JS.hypot(vx, vy)
        if len < 1e-9 { continue }
        let dx = vx / len
        let dy = vy / len
        let travel = len * strength
        let n = Swift.max(1, JS.ceil(Swift.abs(travel) / maxStep - 1e-9))
        let z = travel / n
        var k = 0.0
        while k < n {
            let t = (k + 0.5) / n
            let px = a.x + vx * t
            let py = a.y + vy * t
            for j in 0..<Swift.max(0, tines) {
                let off = (Double(j) - Double(tines - 1) / 2) * spacing
                out.append(.move(.drag, x: roundMarbling(px - dy * off), y: roundMarbling(py + dx * off), dx: roundMarbling(dx), dy: roundMarbling(dy), z: roundMarbling(Swift.min(maxStep, z)), c: roundMarbling(reach)))
            }
            k += 1
        }
    }
    return out
}

/**
 * The operations a marbling brush stroke adds to a bath (`marblingBrushOps`): drops of `color` along
 * the path (`action` drop: tip-sized, `spacing`/16 tip sizes apart, smaller with less pressure) or
 * stylus / comb drag steps along it (`action` drag: reach half the tip).
 */
public func marblingBrushOps(_ m: MarblingSettings, _ tipSize: Double, _ color: String, _ points: [PenPoint]) -> [MarblingOp] {
    if m.action == "drag" { return marblingDragSteps(points.map { Point2(x: $0.x, y: $0.y) }, m.tines, m.spacing, Swift.max(2, tipSize / 2), m.strength) }
    let r = Swift.max(1, tipSize / 2)
    let gap = Swift.max(1, tipSize * (m.spacing / 16))
    var ops: [MarblingOp] = []
    var last: PenPoint? = nil
    for p in points {
        if let l = last, JS.hypot(p.x - l.x, p.y - l.y) < gap { continue }
        ops.append(marblingDrop(p.x, p.y, r * (0.6 + 0.4 * (p.pressure ?? 1)), color))
        last = p
    }
    return ops
}

// MARK: - Drawing: drop outlines moved forward

/// Longest outline edge, document pixels: longer edges get points added as the ink stretches.
public let MARBLING_MAX_EDGE = 1.5
/// Shortest outline edge kept: closer points are merged.
public let MARBLING_MIN_EDGE = 0.25
/// Fewest points on a drop's outline.
public let MARBLING_MIN_POINTS = 24
/// Most points added to one edge by one operation.
public let MARBLING_MAX_SPLIT = 256
/// At most this many outline points in one bath: print it to start again.
public let MAX_MARBLING_POINTS = 2_000_000
/// Sub-rows per pixel row when filling the outlines (vertical antialiasing).
public let MARBLING_SUBROWS = 4

/// One drop's outline as it floats now: points in order (counter-clockwise when dropped).
public struct MarblingOutline: Sendable {
    public var color: String
    public var x: [Double]
    public var y: [Double]
    /// Bounds of the points: minX, minY, maxX, maxY.
    public var box: (Double, Double, Double, Double)

    init(color: String, x: [Double], y: [Double]) {
        var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
        x.withUnsafeBufferPointer { xs in
            y.withUnsafeBufferPointer { ys in
                for i in 0..<xs.count {
                    let a = xs[i], b = ys[i]
                    if a < x0 { x0 = a }
                    if a > x1 { x1 = a }
                    if b < y0 { y0 = b }
                    if b > y1 { y1 = b }
                }
            }
        }
        self.color = color
        self.x = x
        self.y = y
        self.box = (x0, y0, x1, y1)
    }
}

/// The outlines of every drop on a bath, oldest first, after all its operations.
public struct MarblingState: Sendable {
    public var outlines: [MarblingOutline]
    public var points: Int
}

public let EMPTY_MARBLING_STATE = MarblingState(outlines: [], points: 0)

/// Where `op` moves the point (x, y).
@inline(__always)
private func moveForward(_ op: MarblingOp, _ x: Double, _ y: Double) -> (Double, Double) {
    switch op.kind {
    case .drop:
        let ex = x - op.x
        let ey = y - op.y
        let d2 = ex * ex + ey * ey
        if d2 == 0 { return (x, y) }
        let k = ((1 + (op.r * op.r) / d2) as Double).squareRoot()
        return (op.x + ex * k, op.y + ey * k)
    case .line:
        let dist = Swift.abs((y - op.y) * op.dx - (x - op.x) * op.dy)
        let s = (op.z * op.c) / (dist + op.c)
        return (x + s * op.dx, y + s * op.dy)
    case .drag:
        let fx = x - op.x
        let fy = y - op.y
        let t = (fx * fx + fy * fy) / (op.c * op.c)
        if t >= 1 { return (x, y) }
        let f = (1 - t) * (1 - t)
        return (x + op.z * op.dx * f, y + op.z * op.dy * f)
    }
}

/// A drop's outline: a circle of points, counter-clockwise, about MARBLING_MAX_EDGE apart.
private func dropOutline(_ op: MarblingOp) -> MarblingOutline {
    let n = Swift.max(MARBLING_MIN_POINTS, Int(JS.ceil((2 * Double.pi * op.r) / MARBLING_MAX_EDGE)))
    var x = [Double](repeating: 0, count: n)
    var y = [Double](repeating: 0, count: n)
    for i in 0..<n {
        let a = (2 * Double.pi * Double(i)) / Double(n)
        x[i] = op.x + op.r * JS.cos(a)
        y[i] = op.y + op.r * JS.sin(a)
    }
    return MarblingOutline(color: op.color, x: x, y: y)
}

/// Moves one outline by `op`, splitting long edges and merging close points (`moveOutline`).
private func moveOutline(_ o: MarblingOutline, _ op: MarblingOp) -> MarblingOutline {
    if op.kind == .drag {
        // A stylus step moves nothing beyond its reach.
        let (x0, y0, x1, y1) = o.box
        let nx = op.x < x0 ? x0 : op.x > x1 ? x1 : op.x
        let ny = op.y < y0 ? y0 : op.y > y1 ? y1 : op.y
        if (nx - op.x) * (nx - op.x) + (ny - op.y) * (ny - op.y) >= op.c * op.c { return o }
    }
    var xs: [Double] = []
    var ys: [Double] = []
    xs.reserveCapacity(o.x.count + 8)
    ys.reserveCapacity(o.x.count + 8)
    o.x.withUnsafeBufferPointer { ox in
        o.y.withUnsafeBufferPointer { oy in
            let n = ox.count
            var lx = Double.nan
            var ly = Double.nan
            @inline(__always) func keep(_ x: Double, _ y: Double) {
                if !xs.isEmpty && JS.hypot(x - lx, y - ly) < MARBLING_MIN_EDGE { return }
                xs.append(x)
                ys.append(y)
                lx = x
                ly = y
            }
            var (ax, ay) = moveForward(op, ox[0], oy[0])
            for i in 0..<n {
                let j = i + 1 == n ? 0 : i + 1
                keep(ax, ay)
                let (bx, by) = moveForward(op, ox[j], oy[j])
                let len = JS.hypot(bx - ax, by - ay)
                if len > MARBLING_MAX_EDGE {
                    let k = Swift.min(MARBLING_MAX_SPLIT, Int(JS.ceil(len / MARBLING_MAX_EDGE)) - 1)
                    let sx = ox[i]
                    let sy = oy[i]
                    let tx = ox[j] - sx
                    let ty = oy[j] - sy
                    if k >= 1 {
                        for m in 1...k {
                            let t = Double(m) / Double(k + 1)
                            let (px, py) = moveForward(op, sx + tx * t, sy + ty * t)
                            keep(px, py)
                        }
                    }
                }
                ax = bx
                ay = by
            }
        }
    }
    // The closing edge may have brought the last point onto the first.
    while xs.count > 3 && JS.hypot(xs[xs.count - 1] - xs[0], ys[ys.count - 1] - ys[0]) < MARBLING_MIN_EDGE {
        xs.removeLast()
        ys.removeLast()
    }
    return MarblingOutline(color: o.color, x: xs, y: ys)
}

/// The outlines after `ops`, starting from `state` (`advanceMarbling`).
public func advanceMarbling(_ state: MarblingState, _ ops: [MarblingOp]) -> MarblingState {
    var outlines = state.outlines
    for op in ops {
        for i in outlines.indices { outlines[i] = moveOutline(outlines[i], op) }
        if op.kind == .drop { outlines.append(dropOutline(op)) }
    }
    var points = 0
    for o in outlines { points += o.x.count }
    return MarblingState(outlines: outlines, points: points)
}

/**
 * Fills the outlines over a `width × height` canvas, newest drop on top, antialiased
 * (`fillMarbling`): MARBLING_SUBROWS sub-rows per pixel row, exact span coverage along each,
 * non-zero winding. RGBA bytes, row by row.
 */
public func fillMarbling(_ state: MarblingState, _ ground: String, _ width: Int, _ height: Int) -> [UInt8] {
    let S = MARBLING_SUBROWS
    let Sd = Double(S)
    let rows = height * S
    let outlines = state.outlines
    let colours = outlines.map { marblingHexRgb($0.color) }
    let g = marblingHexRgb(ground)
    // Sub-row s samples y = (s + 0.5) / S; an edge crosses it when min(y) <= ys < max(y).
    @inline(__always) func span(_ y0: Double, _ y1: Double) -> (Int, Int)? {
        let lo = Swift.min(y0, y1)
        let hi = Swift.max(y0, y1)
        let s0 = Swift.max(0, JS.ceil(lo * Sd - 0.5))
        let s1 = Swift.min(Double(rows - 1), JS.ceil(hi * Sd - 0.5) - 1)
        if !(s0 <= s1) { return nil }
        return (Int(s0), Int(s1))
    }
    var counts = [Int](repeating: 0, count: rows + 1)
    for o in outlines {
        let n = o.x.count
        for i in 0..<n {
            let j = i + 1 == n ? 0 : i + 1
            let y0 = o.y[i], y1 = o.y[j]
            if y0 == y1 { continue }
            guard let (s0, s1) = span(y0, y1) else { continue }
            for s in s0...s1 { counts[s + 1] += 1 }
        }
    }
    if rows > 0 { for s in 0..<rows { counts[s + 1] += counts[s] } }
    let total = counts[rows]
    var cx = [Double](repeating: 0, count: total)
    var cid = [Int32](repeating: 0, count: total)
    var cdir = [Int8](repeating: 0, count: total)
    var fillAt = Array(counts[0..<rows])
    for (id, o) in outlines.enumerated() {
        let n = o.x.count
        for i in 0..<n {
            let j = i + 1 == n ? 0 : i + 1
            let x0 = o.x[i], y0 = o.y[i], x1 = o.x[j], y1 = o.y[j]
            if y0 == y1 { continue }
            guard let (s0, s1) = span(y0, y1) else { continue }
            let dir: Int8 = y1 > y0 ? 1 : -1
            for s in s0...s1 {
                let ys = (Double(s) + 0.5) / Sd
                let k = fillAt[s]
                fillAt[s] += 1
                cx[k] = x0 + ((ys - y0) * (x1 - x0)) / (y1 - y0)
                cid[k] = Int32(id)
                cdir[k] = dir
            }
        }
    }
    var out = [UInt8](repeating: 0, count: width * height * 4)
    var acc = [Double](repeating: 0, count: width * 3)
    var winding = [Int32](repeating: 0, count: outlines.count)
    var heap: [Int32] = []
    var order: [Int] = []
    let widthD = Double(width)
    func addSpan(_ xa: Double, _ xb: Double, _ c: (Double, Double, Double)) {
        let a = JS.max(0, xa)
        let e = JS.min(widthD, xb)
        if e <= a { return }
        let pa = Int(JS.floor(a))
        let pe = Swift.min(width - 1, Int(JS.ceil(e)) - 1)
        if pa > pe { return }
        for p in pa...pe {
            let pd = Double(p)
            let cov = Swift.min(e, pd + 1) - Swift.max(a, pd)
            if cov <= 0 { continue }
            acc[p * 3] += c.0 * cov
            acc[p * 3 + 1] += c.1 * cov
            acc[p * 3 + 2] += c.2 * cov
        }
    }
    func push(_ id: Int32) {
        heap.append(id)
        var i = heap.count - 1
        while i > 0 {
            let p = (i - 1) >> 1
            if heap[p] >= heap[i] { break }
            heap.swapAt(p, i)
            i = p
        }
    }
    func pop() {
        let last = heap.removeLast()
        if heap.isEmpty { return }
        heap[0] = last
        var i = 0
        while true {
            let l = 2 * i + 1
            let r = l + 1
            var m = i
            if l < heap.count && heap[l] > heap[m] { m = l }
            if r < heap.count && heap[r] > heap[m] { m = r }
            if m == i { break }
            heap.swapAt(m, i)
            i = m
        }
    }
    func top() -> Int {
        while !heap.isEmpty && winding[Int(heap[0])] == 0 { pop() }
        return heap.isEmpty ? -1 : Int(heap[0])
    }
    for row in 0..<height {
        for p in 0..<acc.count { acc[p] = 0 }
        for sub in 0..<S {
            let s = row * S + sub
            let a = s == 0 ? 0 : counts[s]
            let b = counts[s + 1]
            order.removeAll(keepingCapacity: true)
            if a < b { for k in a..<b { order.append(k) } }
            order.sort { p, q in
                if cx[p] != cx[q] { return cx[p] < cx[q] }
                if cid[p] != cid[q] { return cid[p] < cid[q] }
                return cdir[p] < cdir[q]
            }
            heap.removeAll(keepingCapacity: true)
            var x = -Double.infinity
            var id = -1
            for k in order {
                let xk = cx[k]
                addSpan(x, xk, id < 0 ? g : colours[id])
                let o = Int(cid[k])
                let before = winding[o]
                winding[o] = before + Int32(cdir[k])
                if before == 0 { push(Int32(o)) }
                id = top()
                x = xk
            }
            addSpan(x, .infinity, id < 0 ? g : colours[id])
            for k in order { winding[Int(cid[k])] = 0 }
        }
        for p in 0..<width {
            let i = (row * width + p) * 4
            out[i] = JS.u8c(JS.round(acc[p * 3] / Sd))
            out[i + 1] = JS.u8c(JS.round(acc[p * 3 + 1] / Sd))
            out[i + 2] = JS.u8c(JS.round(acc[p * 3 + 2] / Sd))
            out[i + 3] = 255
        }
    }
    return out
}

/// Draws a bath's outlines over a `width × height` canvas as a layer surface (`renderMarblingState`).
public func renderMarblingState(_ state: MarblingState, _ ground: String, _ width: Int, _ height: Int) -> TiledSurface {
    let pixels = fillMarbling(state, ground, width, height)
    var tiles = OrderedMap<TileKey, Tile>()
    var ty = 0
    while ty * TILE < height {
        var tx = 0
        while tx * TILE < width {
            var data = [UInt8](repeating: 0, count: TILE * TILE * 4)
            let h = Swift.min(TILE, height - ty * TILE)
            let w = Swift.min(TILE, width - tx * TILE)
            for y in 0..<h {
                let src = ((ty * TILE + y) * width + tx * TILE) * 4
                let dst = y * TILE * 4
                for k in 0..<(w * 4) { data[dst + k] = pixels[src + k] }
            }
            if let tile = finishTile(data, 4, 0) { tiles.set(tileKey(tx, ty), tile) }
            tx += 1
        }
        ty += 1
    }
    return TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
}

/// Draws the whole bath (replaying its operations) over a `width × height` canvas.
public func renderMarblingBath(_ bath: MarblingBath, _ width: Int, _ height: Int) -> TiledSurface {
    renderMarblingState(advanceMarbling(EMPTY_MARBLING_STATE, bath.ops), bath.ground, width, height)
}

// MARK: - Classic patterns

public let MARBLING_PATTERNS = ["stone", "nonpareil", "feathered"]
/// The inks a pattern drops when none are given.
public let DEFAULT_MARBLING_INKS = ["#1d3557", "#c8553d", "#f2c14e", "#2a9d8f"]

/// A small seeded generator (mulberry32): the same numbers as the TS core's `marblingRandom`.
public struct MarblingRandom {
    var a: UInt32
    public init(seed: UInt32) { a = seed }
    public mutating func next() -> Double {
        a = a &+ 0x6d2b79f5
        var t = a
        t = (t ^ (t >> 15)) &* (t | 1)
        t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
        return Double(t ^ (t >> 14)) / 4294967296
    }
}

/// The operations of a classic pattern over a `width × height` bath, with `inks` in turn (`marblingPatternOps`).
public func marblingPatternOps(_ pattern: String, _ widthIn: Int, _ heightIn: Int, _ inks: [String], _ seed: UInt32) -> [MarblingOp] {
    var rnd = MarblingRandom(seed: seed)
    var ops: [MarblingOp] = []
    let width = Double(widthIn), height = Double(heightIn)
    let size = (width * height).squareRoot()
    func stone(_ count: Int, _ rMin: Double, _ rMax: Double) {
        for i in 0..<count {
            let x = rnd.next() * width
            let y = rnd.next() * height
            let r = rMin + rnd.next() * (rMax - rMin)
            ops.append(marblingDrop(x, y, r, inks[i % inks.count]))
        }
    }
    if pattern == "stone" {
        stone(110, size * 0.03, size * 0.08)
    } else if pattern == "nonpareil" {
        stone(200, size * 0.025, size * 0.06)
        let rake = Swift.max(16, width / 8)
        let passes = Swift.max(2, Int(JS.round(height / rake)))
        for i in 0..<passes {
            let y = (Double(i) + 0.5) * (height / Double(passes))
            let from = i % 2 != 0 ? Point2(x: width, y: y) : Point2(x: 0, y: y)
            let to = i % 2 != 0 ? Point2(x: 0, y: y) : Point2(x: width, y: y)
            ops += marblingCombLines(from, to, 1, 0, 0.25, size * 0.02)
        }
        let fine = Swift.max(4, width / 40)
        ops += marblingCombLines(Point2(x: width / 2, y: 0), Point2(x: width / 2, y: height), Int(JS.ceil(width / fine)) + 1, fine, 0.12, Swift.max(1.5, fine * 0.2))
    } else {
        let bands = Swift.max(6, Int(JS.round(height / (size * 0.05))))
        let r = (height / Double(bands)) * 0.55
        for b in 0..<bands {
            let y = (Double(b) + 0.5) * (height / Double(bands))
            let ink = inks[b % inks.count]
            var x = r
            while x < width + r {
                ops.append(marblingDrop(x + (rnd.next() - 0.5) * r * 0.3, y, r, ink))
                x += r * 1.6
            }
        }
        let teeth = Swift.max(6, Int(JS.round(width / (size * 0.06))))
        for i in 0..<teeth {
            let x = (Double(i) + 0.5) * (width / Double(teeth))
            let from = i % 2 != 0 ? Point2(x: x, y: height) : Point2(x: x, y: 0)
            let to = i % 2 != 0 ? Point2(x: x, y: 0) : Point2(x: x, y: height)
            ops += marblingCombLines(from, to, 1, 0, 0.18, size * 0.015)
        }
    }
    return ops
}

// MARK: - Document

extension PaintDocumentState {
    func removingMarbling(_ ids: [String]) {
        guard var m = marbling, ids.contains(where: { m.has($0) }) else { return }
        for id in ids { _ = m.delete(id) }
        marbling = m
    }
}

// MARK: - Controller

extension PaintEditorController {
    private func requireMarblingIdle(_ what: String) throws {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before \(what).") }
    }

    /// Whether the layer still shows what its bath last drew (a loaded bath is trusted as it was saved).
    func marblingInSync(_ layer: PaintLayer, _ bath: MarblingBath) -> Bool {
        guard let drawn = bath.drawn else {
            bath.drawn = (layer.pixelSurface, layer.pixelOffset.x, layer.pixelOffset.y)
            return true
        }
        return drawn.surface === layer.pixelSurface && drawn.x == layer.pixelOffset.x && drawn.y == layer.pixelOffset.y
    }

    /// A marbling brush works only on a bath, and other brushes don't paint into one (`requireMarblingLayer`).
    func requireMarblingLayer(_ d: PaintDocumentState, _ i: PaintStrokeInit) throws {
        let brush = try strokeBrush(i)
        let id = i.layerId ?? d.activeLayerId
        let layer = id.flatMap { findLayer(d.layers, $0)?.layer }
        let bath = id.flatMap { d.marbling?.get($0) }
        if brush.marbling != nil {
            guard let bath, let layer, layer.isPixel else { throw PaintEditorError("The \(brush.name) brush works on a marbling bath; start one on this layer (start_marbling) first.") }
            if !marblingInSync(layer, bath) { throw PaintEditorError("Layer \"\(layer.name)\" was changed by another edit since its bath was last drawn; print the bath (print_marbling) and start a new one, or undo that edit.") }
            return
        }
        if let bath, let layer, layer.isPixel, marblingInSync(layer, bath) {
            throw PaintEditorError("Layer \"\(layer.name)\" is a marbling bath; marble it with a marbling brush (Ink drop, Stylus, Comb) or the marbling tools, or print it first (print_marbling) to paint on it.")
        }
    }

    /// What a marbling brush stroke along `points` adds to the bath (`marblingStrokeOps`).
    func marblingStrokeOps(_ brush: PaintBrush, _ color: String, _ points: [PenPoint]) -> [MarblingOp] {
        guard let m = brush.marbling else { return [] }
        return marblingBrushOps(m, brush.tip.size, color, points)
    }

    /// Ends a marbling brush stroke: its path's drops or drags go into the bath as one undo step. Returns the operations added.
    func finishMarblingStroke(_ brush: PaintBrush, _ layerId: String, _ color: String, _ points: [PenPoint]) throws -> Int {
        guard let layer = findLayer(doc.layers, layerId)?.layer, layer.isPixel, let bath = doc.marbling?.get(layerId) else { return 0 }
        let ops = marblingStrokeOps(brush, color, points)
        if ops.isEmpty {
            emit()
            return 0
        }
        _ = try addMarbling(layer, bath, ops, "\(brush.name) stroke")
        return ops.count
    }

    /// The bath of a layer, checked, for a marbling tool.
    private func marblingTarget(_ layerId: String?, _ what: String) throws -> (layer: PaintLayer, bath: MarblingBath) {
        try requireMarblingIdle(what)
        let layer = try paintTarget(layerId, what)
        guard let bath = doc.marbling?.get(layer.id) else { throw PaintEditorError("Layer \"\(layer.name)\" has no marbling bath; start one (start_marbling) first.") }
        if !marblingInSync(layer, bath) { throw PaintEditorError("Layer \"\(layer.name)\" was changed by another edit since its bath was last drawn; print the bath to keep what is there (print_marbling) and start a new one, or undo that edit.") }
        return (layer, bath)
    }

    /// Draws `ops` added to a layer's bath and commits it as one undo step.
    private func addMarbling(_ layer: PaintLayer, _ bath: MarblingBath, _ ops: [MarblingOp], _ label: String) throws -> MarblingBath {
        if bath.ops.count + ops.count > MAX_MARBLING_OPS {
            throw PaintEditorError("The bath on layer \"\(layer.name)\" would hold \(bath.ops.count + ops.count) operations, more than \(MAX_MARBLING_OPS); print it (print_marbling) and start a new bath on top, or use fewer drops or a coarser comb.")
        }
        let next = MarblingBath(ground: bath.ground, ops: bath.ops + ops)
        let state = advanceMarbling(marblingState(bath), ops)
        if state.points > MAX_MARBLING_POINTS {
            throw PaintEditorError("The bath on layer \"\(layer.name)\" would hold \(state.points) outline points, more than \(MAX_MARBLING_POINTS) (fine combing stretches the ink into long threads); print it (print_marbling) and start a new bath on top, or comb more coarsely.")
        }
        rememberMarbling(next, state)
        drawBath(layer, next, label)
        return next
    }

    private func rememberMarbling(_ bath: MarblingBath, _ state: MarblingState) {
        marblingStates = Array(([(bath: bath, state: state)] + marblingStates.filter { $0.bath !== bath }).prefix(3))
    }

    private func marblingState(_ bath: MarblingBath) -> MarblingState {
        if let hit = marblingStates.first(where: { $0.bath === bath }) { return hit.state }
        let state = advanceMarbling(EMPTY_MARBLING_STATE, bath.ops)
        rememberMarbling(bath, state)
        return state
    }

    private func drawBath(_ layer: PaintLayer, _ bath: MarblingBath, _ label: String) {
        let drawn = renderMarblingState(marblingState(bath), bath.ground, doc.canvas.width, doc.canvas.height)
        let off = layer.pixelOffset
        let surface = off.x != 0 || off.y != 0 ? translateSurface(drawn, Double(-off.x), Double(-off.y)) : drawn
        bath.drawn = (surface, off.x, off.y)
        commit(label, doc.with { d in
            d.layers = mapLayer(doc.layers, layer.id) { $0.withSurface(surface) }
            var m = d.marbling ?? OrderedMap()
            m.set(layer.id, bath)
            d.marbling = m
        })
    }

    private func marblingInfo(_ layerId: String, _ bath: MarblingBath) -> MarblingBathInfo {
        var drops = 0, lines = 0, drags = 0
        for op in bath.ops {
            switch op.kind {
            case .drop: drops += 1
            case .line: lines += 1
            case .drag: drags += 1
            }
        }
        let layer = findLayer(doc.layers, layerId)?.layer
        return MarblingBathInfo(layerId: layerId, ground: bath.ground, operations: bath.ops.count, drops: drops, combLines: lines, dragSteps: drags, inks: marblingInks(bath), inSync: layer.map { $0.isPixel && marblingInSync($0, bath) } ?? false)
    }

    /// Turns a pixel layer into a marbling bath of `ground` colour (default warm white). One undo step.
    @discardableResult
    public func startMarbling(layerId: String? = nil, ground groundIn: String? = nil) throws -> MarblingBathInfo {
        try requireMarblingIdle("starting a marbling bath")
        let layer = try paintTarget(layerId, "start a marbling bath on")
        if doc.liveStrokes?.get(layer.id) != nil { throw PaintEditorError("Layer \"\(layer.name)\" is a stroke layer; start the bath on a pixel layer (add_layer).") }
        if wet.isWet(layer.id) { throw PaintEditorError("Layer \"\(layer.name)\" has wet paint; dry it (dry_paint) or start the bath on another layer.") }
        if doc.marbling?.get(layer.id) != nil { throw PaintEditorError("Layer \"\(layer.name)\" already has a marbling bath; print it (print_marbling) first to start a new one.") }
        let ground = groundIn ?? DEFAULT_MARBLING_GROUND
        if !isHexColor(ground) { throw PaintEditorError("ground \(JSONValue.string(ground).stringified()) is not a colour; use #rrggbb.") }
        let bath = MarblingBath(ground: ground.lowercased(), ops: [])
        drawBath(layer, bath, "Start marbling")
        return marblingInfo(layer.id, bath)
    }

    /// Drops ink of `color` and `radius` (document pixels) at each point, in order. One undo step. Returns the bath and how many drops.
    public func dropMarblingInk(points: [Point2], radius: Double, color: String, layerId: String? = nil) throws -> (bath: MarblingBathInfo, dropped: Int) {
        let (layer, bath) = try marblingTarget(layerId, "drop ink")
        if points.isEmpty { throw PaintEditorError("Give at least one point to drop ink at.") }
        if !(radius >= 1 && radius <= 2000) { throw PaintEditorError("radius \(jsText(radius)) is out of range; use 1..2000 document pixels.") }
        if !isHexColor(color) { throw PaintEditorError("color \(JSONValue.string(color).stringified()) is not a colour; use #rrggbb.") }
        var ops: [MarblingOp] = []
        for (i, p) in points.enumerated() {
            if !(p.x.isFinite && p.y.isFinite) { throw PaintEditorError("points[\(i)] needs finite x and y.") }
            ops.append(marblingDrop(p.x, p.y, radius, color))
        }
        let next = try addMarbling(layer, bath, ops, ops.count == 1 ? "Drop ink" : "Drop inks")
        return (marblingInfo(layer.id, next), ops.count)
    }

    /// Draws a straight comb pass across the whole bath from `from` to `to`. One undo step. Returns the bath and the teeth added.
    public func combMarbling(from: Point2, to: Point2, tines tinesIn: Int? = nil, spacing spacingIn: Double? = nil, strength strengthIn: Double? = nil, sharpness sharpnessIn: Double? = nil, layerId: String? = nil) throws -> (bath: MarblingBathInfo, teeth: Int) {
        let (layer, bath) = try marblingTarget(layerId, "comb")
        if !(from.x.isFinite && from.y.isFinite && to.x.isFinite && to.y.isFinite) { throw PaintEditorError("from and to need finite x and y.") }
        if JS.hypot(to.x - from.x, to.y - from.y) < 1 { throw PaintEditorError("from and to are less than 1 pixel apart; give a pass at least 1 pixel long.") }
        let tines = tinesIn ?? 1
        let spacing = spacingIn ?? 24
        let strength = strengthIn ?? 0.25
        let sharpness = sharpnessIn ?? 6
        if !(tines >= 1 && tines <= 200) { throw PaintEditorError("tines \(tines) is out of range; use a whole number 1..200.") }
        if !(spacing >= 1 && spacing <= 2000) { throw PaintEditorError("spacing \(jsText(spacing)) is out of range; use 1..2000 document pixels.") }
        if !(strength > 0 && strength <= 2) { throw PaintEditorError("strength \(jsText(strength)) is out of range; use more than 0 up to 2.") }
        if !(sharpness >= 0.5 && sharpness <= 500) { throw PaintEditorError("sharpness \(jsText(sharpness)) is out of range; use 0.5..500 document pixels.") }
        let ops = marblingCombLines(from, to, tines, spacing, strength, sharpness)
        let next = try addMarbling(layer, bath, ops, tines == 1 ? "Stylus line" : "Comb")
        return (marblingInfo(layer.id, next), ops.count)
    }

    /// Drags the bath along a path like a stylus (`tines` 1) or a comb held to the path. One undo step. Returns the bath and the steps added.
    public func dragMarbling(points: [Point2], tines tinesIn: Int? = nil, spacing spacingIn: Double? = nil, reach reachIn: Double? = nil, strength strengthIn: Double? = nil, layerId: String? = nil) throws -> (bath: MarblingBathInfo, steps: Int) {
        let (layer, bath) = try marblingTarget(layerId, "drag")
        if points.count < 2 { throw PaintEditorError("Give at least two points for the path.") }
        for (i, p) in points.enumerated() where !(p.x.isFinite && p.y.isFinite) { throw PaintEditorError("points[\(i)] needs finite x and y.") }
        let tines = tinesIn ?? 1
        let spacing = spacingIn ?? 16
        let reach = reachIn ?? 12
        let strength = strengthIn ?? 1
        if !(tines >= 1 && tines <= 40) { throw PaintEditorError("tines \(tines) is out of range; use a whole number 1..40.") }
        if !(spacing >= 2 && spacing <= 400) { throw PaintEditorError("spacing \(jsText(spacing)) is out of range; use 2..400 document pixels.") }
        if !(reach >= 2 && reach <= 400) { throw PaintEditorError("reach \(jsText(reach)) is out of range; use 2..400 document pixels.") }
        if !(strength >= 0.05 && strength <= 3) { throw PaintEditorError("strength \(jsText(strength)) is out of range; use 0.05..3.") }
        let ops = marblingDragSteps(points, tines, spacing, reach, strength)
        if ops.isEmpty { throw PaintEditorError("The path does not move; give points that are apart.") }
        let next = try addMarbling(layer, bath, ops, tines == 1 ? "Stylus" : "Comb")
        return (marblingInfo(layer.id, next), ops.count)
    }

    /// Adds a classic pattern's drops and combs (stone, nonpareil, feathered) over the whole bath. One undo step. Returns the bath and the operations added.
    public func applyMarblingPattern(_ pattern: String, inks inksIn: [String]? = nil, seed seedIn: Int? = nil, layerId: String? = nil) throws -> (bath: MarblingBathInfo, added: Int) {
        let (layer, bath) = try marblingTarget(layerId, "marble")
        if !MARBLING_PATTERNS.contains(pattern) { throw PaintEditorError("pattern \(JSONValue.string(pattern).stringified()) is not one of \(MARBLING_PATTERNS.joined(separator: ", ")).") }
        let inks = inksIn ?? DEFAULT_MARBLING_INKS
        if inks.isEmpty || inks.count > 8 || inks.contains(where: { !isHexColor($0) }) { throw PaintEditorError("inks must be 1..8 colours, each #rrggbb.") }
        let seed = seedIn ?? 1
        if !(seed >= 0 && seed <= 4294967295) { throw PaintEditorError("seed \(seed) is out of range; use a whole number 0..4294967295.") }
        let ops = marblingPatternOps(pattern, doc.canvas.width, doc.canvas.height, inks.map { $0.lowercased() }, UInt32(seed))
        let next = try addMarbling(layer, bath, ops, "Marbling: \(pattern)")
        return (marblingInfo(layer.id, next), ops.count)
    }

    /// The marbling baths in the painting (or one layer's). Changes nothing.
    public func getMarbling(layerId: String? = nil) throws -> [MarblingBathInfo] {
        let all = (doc.marbling ?? OrderedMap()).filter { findLayer(doc.layers, $0.key)?.layer.isPixel == true }
        if let layerId {
            _ = try requireLayer(layerId)
            return all.filter { $0.key == layerId }.map { marblingInfo($0.key, $0.value) }
        }
        return all.map { marblingInfo($0.key, $0.value) }
    }

    /// Lays the sheet: the bath's pattern stays on the layer as ordinary paint and the bath ends. One undo step.
    @discardableResult
    public func printMarbling(layerId: String? = nil) throws -> (layerId: String, operations: Int) {
        try requireMarblingIdle("printing the bath")
        let layer = try paintTarget(layerId, "print")
        guard let bath = doc.marbling?.get(layer.id) else { throw PaintEditorError("Layer \"\(layer.name)\" has no marbling bath to print; start one with start_marbling.") }
        commit("Print marbling", doc.with { $0.removingMarbling([layer.id]) })
        return (layer.id, bath.ops.count)
    }
}

/// The handlers of the marbling tools (`thick-tools.ts`).
func paintMarblingHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    func point(_ v: JSONValue?) -> Point2 {
        Point2(x: v?.objectValue?["x"]?.numberValue ?? .nan, y: v?.objectValue?["y"]?.numberValue ?? .nan)
    }
    var h: [String: PaintToolHandler] = [:]
    h["start_marbling"] = { a in
        let x = try StartMarblingArguments(a)
        return .object(try c.startMarbling(layerId: x.layerId, ground: x.ground).json)
    }
    h["drop_marbling_ink"] = { a in
        let x = try DropMarblingInkArguments(a)
        let r = try c.dropMarblingInk(points: x.points.map(point), radius: x.radius, color: x.color, layerId: x.layerId)
        var o = r.bath.json
        o["dropped"] = .number(Double(r.dropped))
        return .object(o)
    }
    h["comb_marbling"] = { a in
        let x = try CombMarblingArguments(a)
        let r = try c.combMarbling(from: point(x.from), to: point(x.to), tines: x.tines, spacing: x.spacing, strength: x.strength, sharpness: x.sharpness, layerId: x.layerId)
        var o = r.bath.json
        o["teeth"] = .number(Double(r.teeth))
        return .object(o)
    }
    h["drag_marbling"] = { a in
        let x = try DragMarblingArguments(a)
        let r = try c.dragMarbling(points: x.points.map(point), tines: x.tines, spacing: x.spacing, reach: x.reach, strength: x.strength, layerId: x.layerId)
        var o = r.bath.json
        o["steps"] = .number(Double(r.steps))
        return .object(o)
    }
    h["apply_marbling_pattern"] = { a in
        let x = try ApplyMarblingPatternArguments(a)
        let r = try c.applyMarblingPattern(x.pattern.rawValue, inks: x.inks, seed: x.seed, layerId: x.layerId)
        var o = r.bath.json
        o["added"] = .number(Double(r.added))
        return .object(o)
    }
    h["get_marbling"] = { a in
        let x = try GetMarblingArguments(a)
        return ["baths": .array(try c.getMarbling(layerId: x.layerId).map { .object($0.json) })]
    }
    h["print_marbling"] = { a in
        let x = try PrintMarblingArguments(a)
        let r = try c.printMarbling(layerId: x.layerId)
        return ["layerId": .string(r.layerId), "operations": .number(Double(r.operations))]
    }
    return h
}
