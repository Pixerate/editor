import Foundation
import PixerateCore
import PixerateRaster

/**
 * Elastic paint (#832, `paint-editor/elastic.ts` and the controller's elastic section): a stroke
 * that stays springy after the pen lifts. The stroke lives on a stroke layer (its pixels are
 * redrawn from its points), and a short chain of nodes along its path acts as a string under
 * tension: each free node is pulled toward the straight line through its neighbours and slowed by
 * damping, so the stroke relaxes and snaps straight between its pinned nodes. Plucking pulls one
 * node aside and lets go. Curing stops it, keeping the shape it has.
 *
 * Stepping is deterministic: fixed 1/30 s steps, every node from the positions before the step
 * (Jacobi), values rounded to 1e-4 after each step, so TypeScript and Swift agree exactly.
 */

/// Where an elastic stroke is held: both ends, the start only, or nowhere.
public let ELASTIC_PINS = ["ends", "start", "none"]
/// The engines an elastic brush paints with (those a stroke layer redraws).
public let ELASTIC_ENGINES = ["dab", "mixer", "particle", "bristle"]
/// At most this many elastic strokes are live at once; later ones paint as ordinary strokes.
public let MAX_ELASTIC = 32
/// The most nodes in a stroke's chain.
public let MAX_ELASTIC_NODES = 24
/// Node spacing along the stroke, px (fewer nodes on short strokes).
public let ELASTIC_NODE_SPACING = 32.0
/// The most simulated seconds one `advanceElastic` call runs.
public let MAX_ELASTIC_ADVANCE = 60.0
/// The fixed timestep, seconds.
public let ELASTIC_DT = 1.0 / 30
/// The farthest a pluck may pull a node, px.
public let MAX_ELASTIC_PLUCK = 200.0
/// How near a pluck must be to a free node, px.
public let ELASTIC_PLUCK_REACH = 64.0
/// Spring and damping scales: acceleration = SPRING·tension·(target − p) − DAMP·damping·v.
public let ELASTIC_SPRING = 120.0
public let ELASTIC_DAMP = 10.0

/// The undo label of a pluck (`withElastic` keeps a plucked chain rather than starting it again).
let ELASTIC_PLUCK_LABEL = "Pluck elastic stroke"

/// A brush's elastic settings (engine form, every field present).
public struct ElasticSettings: Equatable, Sendable {
    /// How hard the stroke pulls toward straight, 0.05..1.
    public var tension: Double
    /// How quickly it settles, 0.01..1 (low rings for a long time).
    public var damping: Double
    /// Which ends are held: `ends`, `start` or `none`.
    public var pins: String

    public init(tension: Double = 0.4, damping: Double = 0.25, pins: String = "ends") {
        self.tension = tension
        self.damping = damping
        self.pins = pins
    }

    public var json: JSONValue { ["tension": .number(tension), "damping": .number(damping), "pins": .string(pins)] }
}

public let DEFAULT_ELASTIC = ElasticSettings()

/// `Math.round(v * 10000) / 10000 || 0`.
private func eRound4(_ v: Double) -> Double {
    let r = JS.round(v * 10000) / 10000
    return r == 0 ? 0 : r
}

private func eClamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { Swift.min(hi, Swift.max(lo, v)) }

/// Elastic settings with defaults filled in and values clamped to their ranges.
public func normalizeElastic(_ raw: JSONObject, _ base: ElasticSettings = DEFAULT_ELASTIC) -> ElasticSettings {
    let pins = raw["pins"]?.stringValue
    return ElasticSettings(
        tension: eRound4(rangeValue(raw["tension"], 0.05, 1, base.tension)),
        damping: eRound4(rangeValue(raw["damping"], 0.01, 1, base.damping)),
        pins: pins.map { ELASTIC_PINS.contains($0) } == true ? pins! : base.pins
    )
}

func readElastic(_ raw: JSONValue?, _ base: ElasticSettings?) -> ElasticSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeElastic(r, base ?? DEFAULT_ELASTIC)
}

/// One live elastic stroke.
public struct ElasticEntry: Equatable, Sendable {
    /// `e1`, `e2`, …
    public var id: String
    public var strokeId: String
    public var layerId: String
    /// The chain's nodes, document px (`[x, y]` each).
    public var nodes: [[Double]]
    /// Each node's velocity, px/s (`[x, y]` each).
    public var velocity: [[Double]]
    /// Each stroke point's place along the chain, 0..nodes−1.
    public var along: [Double]
    /// Whether it is still moving (settled strokes are skipped until plucked).
    public var moving: Bool

    public var json: JSONObject {
        func pairs(_ list: [[Double]]) -> JSONValue { .array(list.map { .array([.number($0[0]), .number($0[1])]) }) }
        return ["id": .string(id), "strokeId": .string(strokeId), "layerId": .string(layerId), "nodes": pairs(nodes), "velocity": pairs(velocity),
                "along": .array(along.map { .number($0) }), "moving": .bool(moving)]
    }
}

/// The document's elastic clock and the springy strokes it moves.
public struct ElasticState: Equatable, Sendable {
    /// Simulated seconds the elastic clock has run.
    public var clock: Double
    /// The next id number.
    public var next: Int
    public var entries: [ElasticEntry]

    public var json: JSONValue { ["clock": .number(clock), "next": .number(Double(next)), "entries": .array(entries.map { .object($0.json) })] }
}

/// A chain for these points: nodes evenly along the path, and each point's place on the chain.
public func elasticChain(_ points: [PenPoint]) -> (nodes: [[Double]], along: [Double]) {
    if points.isEmpty { return ([], []) }
    var cum = [0.0]
    for i in 1 ..< points.count { cum.append(cum[i - 1] + JS.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)) }
    let total = cum[cum.count - 1]
    let n = total > 0 ? Swift.min(MAX_ELASTIC_NODES, Swift.max(2, Int(Foundation.ceil(total / ELASTIC_NODE_SPACING)) + 1)) : 1
    var nodes: [[Double]] = []
    var j = 0
    for k in 0 ..< n {
        let target = n == 1 ? 0 : (total * Double(k)) / Double(n - 1)
        while j < points.count - 2 && cum[j + 1] < target { j += 1 }
        let seg = j + 1 < points.count ? cum[j + 1] - cum[j] : 0
        let t = seg > 0 ? eClamp((target - cum[j]) / seg, 0, 1) : 0
        let a = points[j]
        let b = points[Swift.min(j + 1, points.count - 1)]
        nodes.append([eRound4(a.x + (b.x - a.x) * t), eRound4(a.y + (b.y - a.y) * t)])
    }
    let along = cum.map { total > 0 ? eRound4(($0 / total) * Double(n - 1)) : 0 }
    return (nodes, along)
}

/// Whether node `i` of `n` is held by `pins`.
public func elasticPinned(_ pins: String, _ i: Int, _ n: Int) -> Bool {
    (pins != "none" && i == 0) || (pins == "ends" && i == n - 1)
}

/// Where node `i` is pulled: the midpoint of its neighbours, or for a free end the line through the next two.
private func elasticTarget(_ nodes: [[Double]], _ i: Int) -> (Double, Double) {
    let n = nodes.count
    if n < 3 { return (nodes[i][0], nodes[i][1]) }
    if i == 0 { return (2 * nodes[1][0] - nodes[2][0], 2 * nodes[1][1] - nodes[2][1]) }
    if i == n - 1 { return (2 * nodes[n - 2][0] - nodes[n - 3][0], 2 * nodes[n - 2][1] - nodes[n - 3][1]) }
    return ((nodes[i - 1][0] + nodes[i + 1][0]) / 2, (nodes[i - 1][1] + nodes[i + 1][1]) / 2)
}

/**
 * Runs the chain `steps` fixed steps. Returns the new nodes and velocities and whether it still
 * moves (it settles when every free node is slower than 0.2 px/s and within 0.05 px of where it is
 * pulled; its velocities are then zero).
 */
public func stepElastic(_ nodes: [[Double]], _ velocity: [[Double]], _ settings: ElasticSettings, _ steps: Int) -> (nodes: [[Double]], velocity: [[Double]], moving: Bool) {
    var p = nodes
    var v = velocity
    let n = p.count
    let k = ELASTIC_SPRING * settings.tension
    let c = ELASTIC_DAMP * settings.damping
    var s = 0
    while s < steps {
        var np = p
        var nv = v
        var still = true
        for i in 0 ..< n {
            if elasticPinned(settings.pins, i, n) {
                nv[i] = [0, 0]
                continue
            }
            let (tx, ty) = elasticTarget(p, i)
            let ax = k * (tx - p[i][0]) - c * v[i][0]
            let ay = k * (ty - p[i][1]) - c * v[i][1]
            let vx = eRound4(v[i][0] + ax * ELASTIC_DT)
            let vy = eRound4(v[i][1] + ay * ELASTIC_DT)
            nv[i] = [vx, vy]
            np[i] = [eRound4(p[i][0] + vx * ELASTIC_DT), eRound4(p[i][1] + vy * ELASTIC_DT)]
        }
        for i in 0 ..< n {
            if elasticPinned(settings.pins, i, n) { continue }
            let (tx, ty) = elasticTarget(np, i)
            if JS.hypot(nv[i][0], nv[i][1]) >= 0.2 || JS.hypot(tx - np[i][0], ty - np[i][1]) >= 0.05 { still = false }
        }
        p = np
        v = nv
        if still { return (p, v.map { _ in [0, 0] }, false) }
        s += 1
    }
    return (p, v, true)
}

/// The stroke's points moved as its chain moved from `from` to `to` (each point by its place on the chain).
public func elasticPoints(_ points: [PenPoint], _ along: [Double], _ from: [[Double]], _ to: [[Double]]) -> [PenPoint] {
    let n = from.count
    if n == 0 { return points }
    return points.enumerated().map { i, p in
        let u = eClamp(i < along.count ? along[i] : 0, 0, Double(Swift.max(0, n - 1)))
        let a = Swift.min(Int(Foundation.floor(u)), Swift.max(0, n - 1))
        let b = Swift.min(a + 1, n - 1)
        let t = u - Double(a)
        let dx = (to[a][0] - from[a][0]) * (1 - t) + (to[b][0] - from[b][0]) * t
        let dy = (to[a][1] - from[a][1]) * (1 - t) + (to[b][1] - from[b][1]) * t
        var q = p
        q.x = eRound4(p.x + dx)
        q.y = eRound4(p.y + dy)
        return q
    }
}

/// Elastic state read from JSON, or nil when it is not one. Malformed entries are dropped.
public func elasticStateFromJSON(_ raw: JSONValue) -> ElasticState? {
    guard let o = raw.objectValue, let clock = o["clock"]?.finite, clock >= 0, let next = o["next"]?.finite, next == next.rounded(), next >= 1, let list = o["entries"]?.arrayValue else { return nil }
    func pairs(_ v: JSONValue?) -> [[Double]]? {
        guard let a = v?.arrayValue else { return nil }
        var out: [[Double]] = []
        for p in a {
            guard let q = p.arrayValue, q.count == 2, let x = q[0].finite, let y = q[1].finite else { return nil }
            out.append([x, y])
        }
        return out
    }
    var entries: [ElasticEntry] = []
    for r in list {
        guard entries.count < MAX_ELASTIC, let e = r.objectValue else { continue }
        guard let id = e["id"]?.stringValue, let sid = e["strokeId"]?.stringValue, let lid = e["layerId"]?.stringValue,
              let nodes = pairs(e["nodes"]), let velocity = pairs(e["velocity"]), !nodes.isEmpty, nodes.count <= MAX_ELASTIC_NODES, velocity.count == nodes.count else { continue }
        guard let rawAlong = e["along"]?.arrayValue else { continue }
        let along = rawAlong.compactMap(\.finite)
        if along.count != rawAlong.count { continue }
        entries.append(ElasticEntry(id: id, strokeId: sid, layerId: lid, nodes: nodes, velocity: velocity, along: along, moving: e["moving"] == .bool(true)))
    }
    return ElasticState(clock: clock, next: Int(next), entries: entries)
}

/// An elastic stroke as a panel or the view shows it.
public struct ElasticSummary: Equatable, Sendable {
    public var id: String
    public var strokeId: String
    public var layerId: String
    /// Whether it is still moving (false once it settled).
    public var moving: Bool
    /// Its chain of points, document px, from the start of the stroke.
    public var path: [PenPoint]
}

// MARK: - Controller

extension PaintEditorController {
    /// Elastic strokes (#832) stay springy only on a stroke layer: refuses a new one anywhere else.
    func requireElasticLayer(_ d: PaintDocumentState, _ i: PaintStrokeInit) throws {
        let brush = try strokeBrush(i)
        if brush.elastic == nil { return }
        if let id = i.layerId ?? d.activeLayerId, d.liveStrokes?.get(id) != nil { return }
        throw PaintEditorError("The \(brush.name) brush paints elastic strokes, which stay springy only on a stroke layer (its pixels are redrawn as the stroke moves); add one (add_layer with type strokes) and paint there, or remove elastic (set_brush elastic null).")
    }

    /**
     * `next` with its elastic strokes brought up to date for one undo step from `base`
     * (`withElastic` in `controller.ts`): elastic strokes this step laid on a stroke layer start
     * moving; one whose points something else changed starts again from its new shape; one whose
     * stroke is gone or no longer elastic stops.
     */
    func withElastic(_ label: String, _ next: PaintDocumentState, base: PaintDocumentState) -> PaintDocumentState {
        let state = next.elastic
        var live: [(stroke: RecordedStroke, layerId: String)] = []
        var liveIndex: [String: Int] = [:]
        for (layerId, list) in next.liveStrokes ?? OrderedMap() {
            for s in list {
                if let at = liveIndex[s.id] { live[at] = (s, layerId) } else {
                    liveIndex[s.id] = live.count
                    live.append((s, layerId))
                }
            }
        }
        if (state?.entries.isEmpty ?? true) && !live.contains(where: { $0.stroke.brush.elastic != nil }) { return next }
        var old: [String: RecordedStroke] = [:]
        for (_, list) in base.liveStrokes ?? OrderedMap() { for s in list { old[s.id] = s } }
        var idNext = state?.next ?? 1
        var entries: [ElasticEntry] = []
        for e in state?.entries ?? [] {
            guard let at = liveIndex[e.strokeId] else { continue }
            let found = live[at]
            if found.stroke.brush.elastic == nil || found.layerId != e.layerId { continue }
            // A stroke whose points something else changed (an edit, a transform) starts again from its new shape.
            if label != ELASTIC_PLUCK_LABEL, let was = old[e.strokeId], was.points != found.stroke.points {
                entries.append(elasticEntry(e.id, found.stroke, found.layerId))
            } else {
                entries.append(e)
            }
        }
        for (stroke, layerId) in live {
            if entries.count >= MAX_ELASTIC { break }
            if old[stroke.id] != nil || stroke.brush.elastic == nil || entries.contains(where: { $0.strokeId == stroke.id }) { continue }
            entries.append(elasticEntry("e\(idNext)", stroke, layerId))
            idNext += 1
        }
        if state == nil && entries.isEmpty { return next }
        if let state, entries == state.entries, idNext == state.next { return next }
        let updated = ElasticState(clock: state?.clock ?? 0, next: idNext, entries: entries)
        return next.with { $0.elastic = updated }
    }

    /// A fresh elastic entry for a stroke: its chain at rest where the stroke lies.
    private func elasticEntry(_ id: String, _ stroke: RecordedStroke, _ layerId: String) -> ElasticEntry {
        let (nodes, along) = elasticChain(stroke.points)
        return ElasticEntry(id: id, strokeId: stroke.id, layerId: layerId, nodes: nodes, velocity: nodes.map { _ in [0, 0] }, along: along, moving: nodes.count > 1)
    }

    private func elasticStroke(_ e: ElasticEntry, _ d: PaintDocumentState? = nil) -> RecordedStroke? {
        (d ?? doc).liveStrokes?.get(e.layerId)?.first { $0.id == e.strokeId }
    }

    private func elasticPathJSON(_ nodes: [[Double]]) -> JSONValue { .array(nodes.map { ["x": .number($0[0]), "y": .number($0[1])] }) }

    private func describeElastic(_ e: ElasticEntry) -> JSONValue {
        let settings = elasticStroke(e)?.brush.elastic
        return [
            "id": .string(e.id), "strokeId": .string(e.strokeId), "layerId": .string(e.layerId),
            "tension": .number(settings?.tension ?? 0), "damping": .number(settings?.damping ?? 0), "pins": .string(settings?.pins ?? "ends"),
            "state": .string(e.moving ? "moving" : "settled"), "path": elasticPathJSON(e.nodes),
        ]
    }

    /// The elastic strokes still springy, in the order they were laid, and the elastic clock (`list_elastic`).
    public func listElastic() -> JSONObject {
        guard let state = doc.elastic else { return ["clock": .number(0), "elastic": .array([])] }
        return ["clock": .number(state.clock), "elastic": .array(state.entries.map(describeElastic))]
    }

    /// The live elastic strokes (nil before any was laid).
    public var elasticState: ElasticState? { doc.elastic }

    /// The elastic strokes as a panel or the view shows them: id, stroke, layer, whether it moves and its chain.
    public func elasticSummaries() -> [ElasticSummary] {
        (doc.elastic?.entries ?? []).map { e in
            ElasticSummary(id: e.id, strokeId: e.strokeId, layerId: e.layerId, moving: e.moving, path: e.nodes.map { PenPoint(x: $0[0], y: $0[1]) })
        }
    }

    /// Whether an elastic stroke is still moving.
    public var hasMovingElastic: Bool { doc.elastic?.entries.contains { $0.moving } ?? false }

    /// The document with these elastic strokes' points moved from their old chains to their new ones, layer by layer.
    private func withElasticMoves(_ dIn: PaintDocumentState, _ moves: [(entry: ElasticEntry, nodes: [[Double]])], record: Bool) throws -> (doc: PaintDocumentState, bounds: [String: RasterRect]) {
        var d = dIn
        var bounds: [String: RasterRect] = [:]
        var order: [String] = []
        var byLayer: [String: [(entry: ElasticEntry, nodes: [[Double]])]] = [:]
        for m in moves {
            if byLayer[m.entry.layerId] == nil { order.append(m.entry.layerId) }
            byLayer[m.entry.layerId, default: []].append(m)
        }
        for layerId in order {
            let list = byLayer[layerId]!
            guard let layer = findLayer(d.layers, layerId)?.layer, layer.isPixel, let strokes = d.liveStrokes?.get(layerId) else { continue }
            let next = strokes.map { s -> RecordedStroke in
                guard let m = list.first(where: { $0.entry.strokeId == s.id }) else { return s }
                var moved = s
                // A new stroke object in TS: it has no painted area known yet.
                moved.key = newStrokeKey()
                moved.points = elasticPoints(s.points, m.entry.along, m.entry.nodes, m.nodes)
                // Estimated from the paths (not what was painted), so a loaded painting reports the same.
                bounds[m.entry.id] = unionRect(liveStrokeBounds(s), liveStrokeBounds(moved))
                return moved
            }
            d = try withLiveStrokes(d, layer, next, record: record)
        }
        return (d, bounds)
    }

    /**
     * Moves the elastic clock on by `seconds` simulated seconds (above 0, at most
     * `MAX_ELASTIC_ADVANCE`, default 1) in fixed 1/30 s steps: each moving stroke's chain pulls
     * toward straight between its pins and settles, and the stroke is redrawn along it. Not an undo
     * step. Strokes on locked layers wait.
     */
    @discardableResult
    public func advanceElastic(seconds secondsIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before advancing elastic paint.") }
        let seconds = secondsIn ?? 1
        if !(seconds.isFinite && seconds > 0 && seconds <= MAX_ELASTIC_ADVANCE) {
            throw PaintEditorError("seconds \(jsText(seconds)) is out of range; use simulated seconds above 0, at most \(jsText(MAX_ELASTIC_ADVANCE)).")
        }
        guard let state = doc.elastic, state.entries.contains(where: { $0.moving }) else {
            return ["seconds": .number(seconds), "clock": .number(doc.elastic?.clock ?? 0), "moved": .array([]), "skipped": .array([]), "moving": .number(0), "bounds": .null]
        }
        let steps = Swift.max(1, Int(JS.round(seconds / ELASTIC_DT)))
        let clock = JS.round((state.clock + seconds) * 10000) / 10000
        var skipped: [JSONValue] = []
        var moves: [(entry: ElasticEntry, nodes: [[Double]])] = []
        let entries = state.entries.map { e -> ElasticEntry in
            if !e.moving { return e }
            guard let stroke = elasticStroke(e), let settings = stroke.brush.elastic, let layer = findLayer(doc.layers, e.layerId)?.layer, layer.isPixel else { return e }
            if isLayerLocked(layer.locks, .pixels) {
                skipped.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "reason": .string("its layer \"\(layer.name)\" is locked")])
                return e
            }
            let r = stepElastic(e.nodes, e.velocity, settings, steps)
            moves.append((e, r.nodes))
            var next = e
            next.nodes = r.nodes
            next.velocity = r.velocity
            next.moving = r.moving
            return next
        }
        let (d, areas) = try withElasticMoves(doc, moves, record: false)
        var bounds: RasterRect? = nil
        let moved: [JSONValue] = moves.map { m in
            let e = entries.first { $0.id == m.entry.id }!
            let b = areas[e.id]
            bounds = unionRectOpt(bounds, b)
            return ["id": .string(e.id), "strokeId": .string(e.strokeId), "state": .string(e.moving ? "moving" : "settled"), "path": elasticPathJSON(e.nodes), "bounds": rectJSON(b)]
        }
        documentRevision += 1
        doc = d.with { $0.elastic = ElasticState(clock: clock, next: state.next, entries: entries) }
        emit()
        return ["seconds": .number(seconds), "clock": .number(clock), "moved": .array(moved), "skipped": .array(skipped), "moving": .number(Double(entries.filter(\.moving).count)), "bounds": rectJSON(bounds)]
    }

    /**
     * Plucks an elastic stroke (one undo step): pulls its free node nearest (x, y) (within
     * `ELASTIC_PLUCK_REACH` px) by (dx, dy) (at most `MAX_ELASTIC_PLUCK` px) and lets go, so it
     * springs back as the elastic clock runs. Returns the node plucked, the stroke's new path and
     * the area that changed.
     */
    public func pluckElastic(id: String, x: Double, y: Double, dx: Double, dy: Double) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before plucking elastic paint.") }
        let entries = doc.elastic?.entries ?? []
        guard let state = doc.elastic, let e = entries.first(where: { $0.id == id }) else {
            throw PaintEditorError(!entries.isEmpty ? "Unknown elastic id \"\(id)\". Call list_elastic for the ids." : "Unknown elastic id \"\(id)\": the painting has no elastic strokes (paint one with an elastic brush, such as rubber-band, on a stroke layer).")
        }
        for (k, v) in [("x", x), ("y", y), ("dx", dx), ("dy", dy)] where !v.isFinite {
            throw PaintEditorError("\(k) must be a number of document pixels.")
        }
        let pull = JS.hypot(dx, dy)
        if pull > MAX_ELASTIC_PLUCK { throw PaintEditorError("The pluck (\(jsText(JS.round(pull * 10) / 10)) px) is too far; pull at most \(jsText(MAX_ELASTIC_PLUCK)) px.") }
        guard let stroke = elasticStroke(e), let settings = stroke.brush.elastic, let layer = findLayer(doc.layers, e.layerId)?.layer, layer.isPixel else {
            throw PaintEditorError("Elastic stroke \"\(e.id)\" has no stroke to pluck; call list_elastic for the ones there are.")
        }
        if isLayerLocked(layer.locks, .pixels) { throw PaintEditorError("Layer \"\(layer.name)\" has its pixels locked; unlock it (update_layer locks) first.") }
        let n = e.nodes.count
        var best = -1
        var bestD = Double.infinity
        for i in 0 ..< n {
            if elasticPinned(settings.pins, i, n) { continue }
            let d = JS.hypot(e.nodes[i][0] - x, e.nodes[i][1] - y)
            if d < bestD {
                best = i
                bestD = d
            }
        }
        if best < 0 || bestD > ELASTIC_PLUCK_REACH {
            let free = e.nodes.enumerated().filter { !elasticPinned(settings.pins, $0.offset, n) }.map { "(\(jsText(JS.round($0.element[0]))), \(jsText(JS.round($0.element[1]))))" }
            throw PaintEditorError(!free.isEmpty
                ? "No free point of \"\(e.id)\" is within \(jsText(ELASTIC_PLUCK_REACH)) px of (\(jsText(x)), \(jsText(y))); pluck near one of its free points: \(free.prefix(8).joined(separator: ", "))\(free.count > 8 ? ", …" : "") (list_elastic gives the whole path)."
                : "\"\(e.id)\" has no free point to pluck (it is too short, or held at every node).")
        }
        let nodes = e.nodes.enumerated().map { i, p in i == best ? [eRound4(p[0] + dx), eRound4(p[1] + dy)] : p }
        let (d, bounds) = try withElasticMoves(doc, [(e, nodes)], record: true)
        var plucked = e
        plucked.nodes = nodes
        plucked.moving = true
        var nextState = state
        nextState.entries = entries.map { $0.id == e.id ? plucked : $0 }
        commit(ELASTIC_PLUCK_LABEL, d.with { $0.elastic = nextState })
        return ["id": .string(e.id), "strokeId": .string(e.strokeId), "node": .number(Double(best)), "path": elasticPathJSON(nodes), "bounds": rectJSON(bounds[e.id])]
    }

    /**
     * Cures elastic strokes so they stop moving (one undo step): these ids from `listElastic`, or
     * all of them. Each keeps the shape it has as an ordinary stroke on its stroke layer. Returns
     * the ids cured and how many are still springy.
     */
    public func cureElastic(ids: [String]? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before curing elastic paint.") }
        let entries = doc.elastic?.entries ?? []
        if let ids {
            if ids.isEmpty { throw PaintEditorError("ids is empty; give elastic ids from list_elastic, or leave ids out to cure all.") }
            for id in ids where !entries.contains(where: { $0.id == id }) {
                throw PaintEditorError(entries.isEmpty ? "Unknown elastic id \"\(id)\": the painting has no elastic strokes." : "Unknown elastic id \"\(id)\". Call list_elastic for the ids.")
            }
        }
        let cured = entries.filter { ids == nil || ids!.contains($0.id) }
        guard var state = doc.elastic, !cured.isEmpty else { return ["cured": .array([]), "remaining": .number(Double(entries.count))] }
        let names = Set(cured.map(\.id))
        state.entries = entries.filter { !names.contains($0.id) }
        commit(cured.count == 1 ? "Cure elastic stroke" : "Cure elastic strokes", doc.with { $0.elastic = state })
        return ["cured": .array(cured.map { .string($0.id) }), "remaining": .number(Double(state.entries.count))]
    }

    /// One frame of the elastic clock (`playElastic` in TS): advances in whole 1/30 s steps while elastic strokes move.
    func stepLiveElastic(dt: Double, speed: Double, acc: inout Double) -> Bool {
        guard hasMovingElastic else {
            acc = 0
            return false
        }
        if liveStroke != nil || grouping != nil || previewing { return false }
        acc = Swift.min(MAX_ELASTIC_ADVANCE, acc + dt * speed)
        if acc < ELASTIC_DT { return false }
        let seconds = JS.round(Foundation.floor(acc / ELASTIC_DT) * ELASTIC_DT * 10000) / 10000
        acc -= seconds
        if seconds <= 0 { return false }
        do {
            try advanceElastic(seconds: seconds)
            return true
        } catch {
            acc += seconds
            return false
        }
    }
}

/// The handlers of the elastic tools (`elastic-tools.ts`).
func paintElasticHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_elastic"] = { _ in .object(c.listElastic()) }
    h["pluck_elastic"] = { a in
        let x = try PluckElasticArguments(a)
        return .object(try c.pluckElastic(id: x.id, x: x.x, y: x.y, dx: x.dx, dy: x.dy))
    }
    h["advance_elastic"] = { a in
        let x = try AdvanceElasticArguments(a)
        return .object(try c.advanceElastic(seconds: x.seconds))
    }
    h["cure_elastic"] = { a in
        let x = try CureElasticArguments(a)
        return .object(try c.cureElastic(ids: x.ids))
    }
    return h
}
