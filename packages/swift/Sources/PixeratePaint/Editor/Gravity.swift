import Foundation
import PixerateCore
import PixerateRaster

/**
 * Gravity paint (#840, `paint-editor/gravity.ts` and the controller's gravity section): a stroke that
 * is a source of gravity. The brush's `gravity` facet makes the stroke lay a well along its path as
 * well as (or, with a clear tip, instead of) paint: wet paint on the well's layer flows toward the
 * path (away from it with `sign: "repel"`), and within its reach the well can cancel some of the
 * canvas tilt (`override`). Dry paint does not feel it.
 *
 * Wells live on the document (`doc.gravityWells`), so laying, moving, retuning and removing one are
 * undo steps; the water's response is simulated wet time (`gravityField` in `WetFlow.swift`).
 */

/// The engines whose strokes can lay a well.
public let GRAVITY_ENGINES = ["dab", "wet", "mixer", "impasto", "bristle"]
/// At most this many wells on a painting.
public let MAX_GRAVITY_WELLS = 16
/// A well keeps at most this many points of its stroke.
public let MAX_WELL_POINTS = 64
public let GRAVITY_SIGNS = ["attract", "repel"]

/// A brush's gravity settings (engine form, every field present).
public struct GravitySettings: Equatable, Sendable {
    /// Strength of the pull at the path, 0..1 (default 0.5); pen pressure scales it.
    public var mass: Double
    /// How far the pull reaches, in tip radii, 1..40 (default 8).
    public var reach: Double
    /// `attract` pulls wet paint in (default); `repel` pushes it away.
    public var sign: String
    /// How much of the tilt the well cancels within its reach, 0..1 (default 0: tilt and well add).
    public var override: Double

    public init(mass: Double = 0.5, reach: Double = 8, sign: String = "attract", override: Double = 0) {
        self.mass = mass
        self.reach = reach
        self.sign = sign
        self.override = override
    }

    public var json: JSONValue { ["mass": .number(mass), "reach": .number(reach), "sign": .string(sign), "override": .number(override)] }
}

public let DEFAULT_GRAVITY = GravitySettings()

private func gRound4(_ v: Double) -> Double { JS.round(v * 10000) / 10000 }
private func gRound2(_ v: Double) -> Double { JS.round(v * 100) / 100 }
private func gClamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double { Swift.min(hi, Swift.max(lo, v)) }

/// Gravity settings with every field in range (`base` fills the missing ones).
public func normalizeGravity(_ raw: JSONObject, _ base: GravitySettings = DEFAULT_GRAVITY) -> GravitySettings {
    let sign = raw["sign"]?.stringValue
    return GravitySettings(
        mass: gRound4(rangeValue(raw["mass"], 0, 1, base.mass)),
        reach: gRound4(rangeValue(raw["reach"], 1, 40, base.reach)),
        sign: sign == "attract" || sign == "repel" ? sign! : base.sign,
        override: gRound4(rangeValue(raw["override"], 0, 1, base.override))
    )
}

func readGravity(_ raw: JSONValue?, _ base: GravitySettings?) -> GravitySettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeGravity(r, base ?? DEFAULT_GRAVITY)
}

/// A well on the canvas.
public struct GravityWell: Equatable, Sendable {
    /// `g1`, `g2`, …
    public var id: String
    /// The layer whose wet paint it pulls.
    public var layerId: String
    /// Its path, document px (the stroke's points, thinned to at most `MAX_WELL_POINTS`).
    public var points: [Point2]
    /// Strength of the pull, 0..1.
    public var mass: Double
    /// How far the pull reaches, px (2..2000).
    public var reach: Double
    public var sign: String
    /// How much of the tilt it cancels within its reach, 0..1.
    public var override: Double

    /// As saved.
    public var json: JSONValue {
        ["id": .string(id), "layerId": .string(layerId), "points": .array(points.map { ["x": .number($0.x), "y": .number($0.y)] }), "mass": .number(mass), "reach": .number(reach), "sign": .string(sign), "override": .number(override)]
    }

    /// The rectangle its pull can reach (its path's bounds grown by the reach), whole px.
    public var bounds: RasterRect {
        var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
        for p in points {
            x0 = Swift.min(x0, p.x); y0 = Swift.min(y0, p.y)
            x1 = Swift.max(x1, p.x); y1 = Swift.max(y1, p.y)
        }
        let x = Int(Foundation.floor(x0 - reach))
        let y = Int(Foundation.floor(y0 - reach))
        return RasterRect(x: x, y: y, width: Int(Foundation.ceil(x1 + reach)) - x, height: Int(Foundation.ceil(y1 + reach)) - y)
    }

    /// As stroke results and tools describe it.
    public var info: JSONObject {
        ["id": .string(id), "layerId": .string(layerId), "mass": .number(mass), "reach": .number(reach), "sign": .string(sign), "override": .number(override), "bounds": bounds.json, "points": .array(points.map { ["x": .number($0.x), "y": .number($0.y)] })]
    }

    /// As the wet engine feels it.
    public var pull: WetGravityPull {
        WetGravityPull(points: points.map { (x: $0.x, y: $0.y) }, mass: sign == "repel" ? 0 - mass : mass, reach: reach, override: override)
    }
}

/// A stroke's points thinned evenly to at most `MAX_WELL_POINTS`, first and last kept, rounded to 0.01 px.
public func wellPath(_ points: [PenPoint]) -> [Point2] {
    let n = points.count
    if n <= MAX_WELL_POINTS { return points.map { Point2(x: gRound2($0.x), y: gRound2($0.y)) } }
    return (0..<MAX_WELL_POINTS).map { i in
        let p = points[Int(JS.round(Double(i * (n - 1)) / Double(MAX_WELL_POINTS - 1)))]
        return Point2(x: gRound2(p.x), y: gRound2(p.y))
    }
}

/// The well a stroke lays: its path, the brush's mass times the stroke's mean pressure, and the reach in px for the tip size.
public func makeGravityWell(_ id: String, _ layerId: String, _ points: [PenPoint], _ g: GravitySettings, tipSize: Double) -> GravityWell {
    var sum = 0.0
    for p in points { sum += p.pressure ?? 1 }
    let pressure = points.isEmpty ? 1 : sum / Double(points.count)
    return GravityWell(id: id, layerId: layerId, points: wellPath(points), mass: gRound4(gClamp(g.mass * pressure, 0, 1)), reach: gRound2(gClamp((g.reach * tipSize) / 2, 2, 2000)), sign: g.sign, override: g.override)
}

/// The next free well id (`g` and one more than the highest number in use).
public func nextWellId(_ wells: [GravityWell]) -> String {
    var n = 0
    for w in wells { n = Swift.max(n, Int(w.id.dropFirst()) ?? 0) }
    return "g\(n + 1)"
}

/// Wells read from JSON: the ones that are wells, at most `MAX_GRAVITY_WELLS`.
public func gravityWellsFromJSON(_ raw: JSONValue?) -> [GravityWell] {
    guard let list = raw?.arrayValue else { return [] }
    var out: [GravityWell] = []
    for r in list {
        guard out.count < MAX_GRAVITY_WELLS, let o = r.objectValue, let id = o["id"]?.stringValue, let layerId = o["layerId"]?.stringValue, let rawPoints = o["points"]?.arrayValue else { continue }
        let points = rawPoints.compactMap { p -> Point2? in
            guard let x = p.objectValue?["x"]?.finite, let y = p.objectValue?["y"]?.finite else { return nil }
            return Point2(x: x, y: y)
        }
        guard !points.isEmpty, let mass = o["mass"]?.finite, let reach = o["reach"]?.finite, let override = o["override"]?.finite else { continue }
        out.append(GravityWell(id: id, layerId: layerId, points: Array(points.prefix(MAX_WELL_POINTS)), mass: gClamp(mass, 0, 1), reach: gClamp(reach, 2, 2000), sign: o["sign"]?.stringValue == "repel" ? "repel" : "attract", override: gClamp(override, 0, 1)))
    }
    return out
}

// MARK: - Controller

extension PaintEditorController {
    /// The water follows the document's gravity wells through every change, undo and load included.
    func syncGravityWells() {
        // `emit` runs during init, before the wet layers exist.
        guard let wet else { return }
        let wells = doc.gravityWells ?? []
        var byLayer: [String: [WetGravityPull]] = [:]
        for w in wells {
            guard let l = findLayer(doc.layers, w.layerId)?.layer, l.isPixel else { continue }
            byLayer[w.layerId, default: []].append(w.pull)
        }
        wet.setGravityWells(byLayer)
    }

    /// The well a stroke with a gravity brush lays, or nil (no gravity, no points, or the painting has `MAX_GRAVITY_WELLS`).
    func wellOf(_ session: PaintStrokeSession, _ d: PaintDocumentState) -> GravityWell? {
        guard let g = session.initValues.brush.gravity, !session.points.isEmpty, (d.gravityWells?.count ?? 0) < MAX_GRAVITY_WELLS else { return nil }
        return makeGravityWell(nextWellId(d.gravityWells ?? []), session.layerId, session.points, g, tipSize: Swift.max(1, session.initValues.brush.tip.size))
    }

    /// The gravity wells on the canvas, in the order they were laid.
    public func listGravityWells() -> [GravityWell] { doc.gravityWells ?? [] }

    private func unknownWell(_ id: String, _ wells: [GravityWell]) -> PaintEditorError {
        PaintEditorError(wells.isEmpty ? "Unknown gravity well \"\(id)\": the painting has no gravity wells." : "Unknown gravity well \"\(id)\". Call list_gravity_wells for the ids.")
    }

    /**
     * Retunes or moves a well (one undo step): `mass` 0..1, `reach` px (2..2000), `sign`, `override`
     * 0..1, and `dx` / `dy` px to move its path. Returns the well as it is now.
     */
    @discardableResult
    public func updateGravityWell(_ id: String, mass: Double? = nil, reach: Double? = nil, sign: String? = nil, override: Double? = nil, dx: Double? = nil, dy: Double? = nil) throws -> GravityWell {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before changing a gravity well.") }
        let wells = doc.gravityWells ?? []
        guard let w = wells.first(where: { $0.id == id }) else { throw unknownWell(id, wells) }
        func range(_ name: String, _ v: Double?, _ lo: Double, _ hi: Double) throws {
            if let v, !(v.isFinite && v >= lo && v <= hi) { throw PaintEditorError("\(name) \(jsText(v)) is out of range; use \(jsText(lo))..\(jsText(hi)).") }
        }
        try range("mass", mass, 0, 1)
        try range("reach", reach, 2, 2000)
        try range("override", override, 0, 1)
        try range("dx", dx, -10000, 10000)
        try range("dy", dy, -10000, 10000)
        if let sign, !GRAVITY_SIGNS.contains(sign) { throw PaintEditorError("sign \"\(sign)\" is not one of attract, repel.") }
        let mx = dx ?? 0
        let my = dy ?? 0
        var next = w
        if mx != 0 || my != 0 { next.points = w.points.map { Point2(x: gRound2($0.x + mx), y: gRound2($0.y + my)) } }
        if let mass { next.mass = gRound4(mass) }
        if let reach { next.reach = gRound2(reach) }
        if let sign { next.sign = sign }
        if let override { next.override = gRound4(override) }
        if next != w { commit("Change gravity well", doc.with { $0.gravityWells = wells.map { $0.id == id ? next : $0 } }) }
        return next
    }

    /**
     * Removes wells by id (one undo step; every id checked first). Wet paint stays where it has
     * flowed to (curing). Returns the ids removed and the wells left.
     */
    public func removeGravityWells(_ ids: [String]) throws -> (removed: [String], wells: [GravityWell]) {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before removing gravity wells.") }
        if ids.isEmpty { throw PaintEditorError("ids is empty; give the gravity well ids to remove (list_gravity_wells lists them).") }
        let wells = doc.gravityWells ?? []
        for id in ids where !wells.contains(where: { $0.id == id }) { throw unknownWell(id, wells) }
        let left = wells.filter { !ids.contains($0.id) }
        let removed = wells.filter { ids.contains($0.id) }.map(\.id)
        commit(removed.count == 1 ? "Remove gravity well" : "Remove gravity wells", doc.with { $0.gravityWells = left.isEmpty ? nil : left })
        return (removed, left)
    }
}

/// The handlers of the gravity well tools (`gravity-tools.ts`).
func paintGravityHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_gravity_wells"] = { _ in
        let wells = c.listGravityWells()
        return ["wells": .array(wells.map { .object($0.info) }), "remaining": .number(Double(Swift.max(0, MAX_GRAVITY_WELLS - wells.count)))]
    }
    h["update_gravity_well"] = { a in
        let x = try UpdateGravityWellArguments(a)
        return .object(try c.updateGravityWell(x.id, mass: x.mass, reach: x.reach, sign: x.sign?.rawValue, override: x.override, dx: x.dx, dy: x.dy).info)
    }
    h["remove_gravity_wells"] = { a in
        let x = try RemoveGravityWellsArguments(a)
        let r = try c.removeGravityWells(x.ids)
        return ["removed": .array(r.removed.map { .string($0) }), "wells": .array(r.wells.map { .object($0.info) })]
    }
    return h
}
