import Foundation
import PixerateCore
import PixerateRaster

/**
 * Infection paint (#831, `paint-editor/infection.ts` and the controller's infection section): a
 * stroke laid with an `infection` brush starts an outbreak at its pen path. As the infection clock
 * runs, a front moves out from there at `rate` px per simulated second, only through paint on the
 * stroke's layer (and bare canvas within `jump` px of paint), and every paint pixel it reaches
 * shifts toward the stroke's colour by `strength`. It stops at `reach`, or when it is cured.
 *
 * Distances are integer chamfer distances (3 along a row or column, 4 diagonally), so the Swift
 * port reaches exactly the pixels the TypeScript core does. With `chaos`, each step also costs a
 * seeded amount (`infectionCost`) and each pixel holds out a while (`infectionHold`), so the front
 * runs in fingers and leaves pockets; it runs on to `infectionEnd` so it ends up catching the same.
 */

/// The engines whose strokes can infect.
public let INFECTION_ENGINES = ["dab", "mixer", "impasto", "particle", "bristle"]
/// At most this many outbreaks are watched on a painting.
public let MAX_INFECTIONS = 32
/// The most simulated seconds one `advanceInfection` call moves the clock.
public let MAX_INFECTION_ADVANCE = 120.0
/// At most this many points of a stroke's path seed its outbreak.
public let MAX_INFECTION_SEEDS = 256
/// A pixel is paint (something to spread through) at this alpha or more.
public let INFECTION_ALPHA: UInt8 = 16

/// A brush's infection settings (engine form, every field present).
public struct InfectionSettings: Equatable, Sendable {
    /// How fast the front moves through paint, px per simulated second, 1..60.
    public var rate: Double
    /// How far the front reaches over bare canvas from paint, px, 0..12 (it crosses gaps up to twice this).
    public var jump: Int
    /// How far infected paint shifts toward the stroke's colour, 0..1.
    public var strength: Double
    /// How far from the stroke's path it spreads before it stops, px, 8..1000.
    public var reach: Int
    /// How unevenly it grows, 0..1: 0 a smooth even front, 1 fingers, branches and late pockets.
    public var chaos: Double

    public init(rate: Double = 8, jump: Int = 2, strength: Double = 0.75, reach: Int = 300, chaos: Double = 0.5) {
        self.rate = rate
        self.jump = jump
        self.strength = strength
        self.reach = reach
        self.chaos = chaos
    }

    public var json: JSONValue { ["rate": .number(rate), "jump": .number(Double(jump)), "strength": .number(strength), "reach": .number(Double(reach)), "chaos": .number(chaos)] }
}

/// The most a pixel adds to the cost of a step into it, at `chaos` 1 (a plain step costs 3 or 4).
public let CHAOS_COST = 24
/// The longest a pixel holds out after the front reaches it, at `chaos` 1, in cost units (3 per px).
public let CHAOS_HOLD = 240

public let DEFAULT_INFECTION = InfectionSettings()

private func iRound4(_ v: Double) -> Double { JS.round(v * 10000) / 10000 }

/// Infection settings with every field in range (`base` fills the missing ones).
public func normalizeInfection(_ raw: JSONObject, _ base: InfectionSettings = DEFAULT_INFECTION) -> InfectionSettings {
    InfectionSettings(
        rate: iRound4(rangeValue(raw["rate"], 1, 60, base.rate)),
        jump: Int(JS.round(rangeValue(raw["jump"], 0, 12, Double(base.jump)))),
        strength: iRound4(rangeValue(raw["strength"], 0, 1, base.strength)),
        reach: Int(JS.round(rangeValue(raw["reach"], 8, 1000, Double(base.reach)))),
        chaos: iRound4(rangeValue(raw["chaos"], 0, 1, base.chaos))
    )
}

func readInfection(_ raw: JSONValue?, _ base: InfectionSettings?) -> InfectionSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeInfection(r, base ?? DEFAULT_INFECTION)
}

/// One watched outbreak.
public struct InfectionEntry: Equatable, Sendable {
    /// `i1`, `i2`, …
    public var id: String
    public var strokeId: String
    public var layerId: String
    /// Where it starts: whole document pixels along the stroke's path.
    public var seeds: [[Int]]
    /// When it started, on the infection clock.
    public var born: Double
    /// How far the front has gone, px.
    public var reached: Double
    /// How many pixels it has recoloured.
    public var infected: Int

    public var json: JSONObject {
        ["id": .string(id), "strokeId": .string(strokeId), "layerId": .string(layerId), "seeds": .array(seeds.map { .array($0.map { .number(Double($0)) }) }),
         "born": .number(born), "reached": .number(reached), "infected": .number(Double(infected))]
    }
}

/// The document's infection clock and the outbreaks it watches.
public struct InfectionState: Equatable, Sendable {
    public var clock: Double
    public var next: Int
    public var entries: [InfectionEntry]

    public var json: JSONValue { ["clock": .number(clock), "next": .number(Double(next)), "entries": .array(entries.map { .object($0.json) })] }
}

/// The seeds of a stroke's outbreak: its points as whole pixels, without repeats, at most `MAX_INFECTION_SEEDS`.
public func infectionSeeds(_ points: [PenPoint]) -> [[Int]] {
    var all: [[Int]] = []
    var seen = Set<[Int]>()
    for p in points {
        let s = [Int(JS.round(p.x)), Int(JS.round(p.y))]
        if seen.insert(s).inserted { all.append(s) }
    }
    if all.count <= MAX_INFECTION_SEEDS { return all }
    return (0 ..< MAX_INFECTION_SEEDS).map { all[($0 * (all.count - 1)) / (MAX_INFECTION_SEEDS - 1)] }
}

/// How far the front goes before it is spent: `reach`, and with chaos far enough on to catch the dearest pockets (`infectionEnd` in TS).
public func infectionEnd(_ s: InfectionSettings) -> Double {
    if s.chaos <= 0 { return Double(s.reach) }
    let limit = s.reach * (3 + Int(Foundation.floor(s.chaos * Double(CHAOS_COST)))) + Int(Foundation.floor(s.chaos * Double(CHAOS_HOLD)))
    return Foundation.ceil(Double(limit * 10000) / 3) / 10000
}

/// How far the front of an outbreak has gone at `clock`.
public func infectionReach(_ s: InfectionSettings, _ born: Double, _ clock: Double) -> Double {
    Swift.min(infectionEnd(s), iRound4(s.rate * Swift.max(0, clock - born)))
}

/// The chamfer distance (or arrival cost) limit, 3 per px, of a reach in px.
public func infectionLimit(_ reached: Double) -> Int { Int(Foundation.floor(reached * 3 + 1e-6)) }

private func lattice(_ cx: Int, _ cy: Int, _ salt: Int) -> Int { Int(Foundation.floor(PixerateRandom.hash2(cx, cy, salt) * 256)) }

private func valueNoise(_ x: Int, _ y: Int, _ c: Int, _ salt: Int) -> Double {
    let cx = Int(Foundation.floor(Double(x) / Double(c)))
    let cy = Int(Foundation.floor(Double(y) / Double(c)))
    let fx = x - cx * c
    let fy = y - cy * c
    let v = lattice(cx, cy, salt) * (c - fx) * (c - fy) + lattice(cx + 1, cy, salt) * fx * (c - fy) + lattice(cx, cy + 1, salt) * (c - fx) * fy + lattice(cx + 1, cy + 1, salt) * fx * fy
    return Double(v) / Double(255 * c * c)
}

private func chaosSalt(_ seed: Int) -> Int { Int(Int32(truncatingIfNeeded: Int32(truncatingIfNeeded: seed) &* 3)) }

/// What a pixel at document (x, y) adds to the cost of a step into it (`infectionCost` in TS).
public func infectionCost(_ x: Int, _ y: Int, _ seed: Int, _ chaos: Double) -> Int {
    if chaos <= 0 { return 0 }
    let s = chaosSalt(seed)
    let vein = Swift.abs(2 * (0.7 * valueNoise(x, y, 11, s + 1) + 0.3 * valueNoise(x, y, 5, s + 2)) - 1)
    let t = Swift.min(1, vein * 2.5)
    return Int(Foundation.floor(chaos * Double(CHAOS_COST) * t * t * (3 - 2 * t)))
}

/// How long a pixel at document (x, y) holds out after the front reaches it (`infectionHold` in TS).
public func infectionHold(_ x: Int, _ y: Int, _ seed: Int, _ chaos: Double) -> Int {
    if chaos <= 0 { return 0 }
    let s = chaosSalt(seed)
    let n = 0.8 * valueNoise(x, y, 8, s + 3) + 0.2 * (Double(lattice(x, y, s + 4)) / 255)
    let t = Swift.min(1, Swift.max(0, (n - 0.35) / 0.3))
    return Int(Foundation.floor(chaos * Double(CHAOS_HOLD) * t * t * (3 - 2 * t)))
}

/// How an outbreak grows unevenly (`InfectionChaos` in TS).
public struct InfectionChaos: Sendable {
    public var amount: Double
    public var seed: Int
    /// The region's top left in document pixels.
    public var x: Int
    public var y: Int
    /// Paint further than this plain chamfer distance from the seeds is never caught.
    public var reachLimit: Int

    public init(amount: Double, seed: Int, x: Int, y: Int, reachLimit: Int) {
        self.amount = amount
        self.seed = seed
        self.x = x
        self.y = y
        self.reachLimit = reachLimit
    }
}

/// Dijkstra over a bucket queue (`chamfer` in TS): costs 3 / 4 a step plus `extra` of the pixel entered; `visit` on each settled pixel.
private func chamfer(_ pass: [UInt8], _ width: Int, _ height: Int, _ seeds: [[Int]], _ limit: Int, _ extra: [Int32]?, _ visit: (Int, Int) -> Void) -> [Int32] {
    var dist = [Int32](repeating: -1, count: width * height)
    var buckets = [[Int]](repeating: [], count: limit + 1)
    for s in seeds {
        let sx = s[0], sy = s[1]
        if sx < 0 || sy < 0 || sx >= width || sy >= height { continue }
        let i = sy * width + sx
        if pass[i] == 0 || dist[i] == 0 { continue }
        dist[i] = 0
        buckets[0].append(i)
    }
    for d in 0 ... limit {
        var b = 0
        while b < buckets[d].count {
            let i = buckets[d][b]
            b += 1
            if dist[i] != Int32(d) { continue }
            visit(i, d)
            let x = i % width
            let y = i / width
            for dy in -1 ... 1 {
                let ny = y + dy
                if ny < 0 || ny >= height { continue }
                for dx in -1 ... 1 {
                    if dx == 0 && dy == 0 { continue }
                    let nx = x + dx
                    if nx < 0 || nx >= width { continue }
                    let j = ny * width + nx
                    if pass[j] == 0 { continue }
                    let nd = d + (dx != 0 && dy != 0 ? 4 : 3) + (extra.map { Int($0[j]) } ?? 0)
                    if nd > limit || (dist[j] >= 0 && Int(dist[j]) <= nd) { continue }
                    dist[j] = Int32(nd)
                    buckets[nd].append(j)
                }
            }
        }
    }
    return dist
}

/// Spreads an outbreak through `pixels` (straight RGBA, `width` × `height`) in place (`spreadInfection` in `infection.ts`).
public func spreadInfection(_ pixels: inout [UInt8], _ width: Int, _ height: Int, _ seeds: [[Int]], _ jump: Int, _ fromLimit: Int, _ toLimit: Int, _ colour: (Int, Int, Int), _ strength: Double, chaos: InfectionChaos? = nil) -> (reached: Int, changed: RasterRect?) {
    let n = width * height
    if n <= 0 || toLimit <= fromLimit { return (0, nil) }
    var paint = [UInt8](repeating: 0, count: n)
    for i in 0 ..< n where pixels[i * 4 + 3] >= INFECTION_ALPHA { paint[i] = 1 }
    var pass = paint
    if jump > 0 {
        var rows = [UInt8](repeating: 0, count: n)
        for y in 0 ..< height {
            let o = y * width
            var count = 0
            for x in 0 ..< Swift.min(width, jump) { count += Int(paint[o + x]) }
            for x in 0 ..< width {
                if x + jump < width { count += Int(paint[o + x + jump]) }
                if x - jump - 1 >= 0 { count -= Int(paint[o + x - jump - 1]) }
                rows[o + x] = count > 0 ? 1 : 0
            }
        }
        pass = [UInt8](repeating: 0, count: n)
        for x in 0 ..< width {
            var count = 0
            for y in 0 ..< Swift.min(height, jump) { count += Int(rows[y * width + x]) }
            for y in 0 ..< height {
                if y + jump < height { count += Int(rows[(y + jump) * width + x]) }
                if y - jump - 1 >= 0 { count -= Int(rows[(y - jump - 1) * width + x]) }
                pass[y * width + x] = count > 0 ? 1 : 0
            }
        }
    }
    let wild = (chaos?.amount ?? 0) > 0
    let plain: [Int32]? = wild ? chamfer(pass, width, height, seeds, chaos!.reachLimit, nil) { _, _ in } : nil
    var extra: [Int32]? = nil
    var hold: [Int32]? = nil
    if wild, let ch = chaos {
        var e = [Int32](repeating: 0, count: n)
        var h = [Int32](repeating: 0, count: n)
        for i in 0 ..< n where pass[i] != 0 {
            let x = i % width
            let y = i / width
            e[i] = Int32(infectionCost(ch.x + x, ch.y + y, ch.seed, ch.amount))
            if paint[i] != 0 { h[i] = Int32(infectionHold(ch.x + x, ch.y + y, ch.seed, ch.amount)) }
        }
        extra = e
        hold = h
    }
    var reached = 0
    var cx0 = width, cy0 = height, cx1 = -1, cy1 = -1
    let (tr, tg, tb) = (Double(colour.0), Double(colour.1), Double(colour.2))
    _ = chamfer(pass, width, height, seeds, toLimit, extra) { i, cost in
        let d = hold.map { cost + Int($0[i]) } ?? cost
        if d <= fromLimit || d > toLimit || paint[i] == 0 { return }
        if let plain, plain[i] < 0 { return }
        let x = i % width
        let y = i / width
        let k = i * 4
        let r = pixels[k], g = pixels[k + 1], bl = pixels[k + 2]
        pixels[k] = JS.u8c(Double(r) + (tr - Double(r)) * strength)
        pixels[k + 1] = JS.u8c(Double(g) + (tg - Double(g)) * strength)
        pixels[k + 2] = JS.u8c(Double(bl) + (tb - Double(bl)) * strength)
        if pixels[k] != r || pixels[k + 1] != g || pixels[k + 2] != bl {
            cx0 = Swift.min(cx0, x)
            cx1 = Swift.max(cx1, x)
            cy0 = Swift.min(cy0, y)
            cy1 = Swift.max(cy1, y)
        }
        reached += 1
    }
    return (reached, cx1 < 0 ? nil : RasterRect(x: cx0, y: cy0, width: cx1 - cx0 + 1, height: cy1 - cy0 + 1))
}

/// Infection state read from JSON, or nil when it is not one.
public func infectionStateFromJSON(_ raw: JSONValue) -> InfectionState? {
    guard let o = raw.objectValue, let clock = o["clock"]?.finite, clock >= 0, let next = o["next"]?.finite, next == next.rounded(), next >= 1, let list = o["entries"]?.arrayValue else { return nil }
    var entries: [InfectionEntry] = []
    for r in list {
        guard entries.count < MAX_INFECTIONS, let e = r.objectValue, let id = e["id"]?.stringValue, let sid = e["strokeId"]?.stringValue, let lid = e["layerId"]?.stringValue,
              let rawSeeds = e["seeds"]?.arrayValue, let born = e["born"]?.finite, let reached = e["reached"]?.finite, reached >= 0,
              let infected = e["infected"]?.finite, infected == infected.rounded(), infected >= 0 else { continue }
        var seeds: [[Int]] = []
        for s in rawSeeds {
            if seeds.count >= MAX_INFECTION_SEEDS { break }
            if let a = s.arrayValue, a.count == 2, let x = a[0].finite, let y = a[1].finite, x == x.rounded(), y == y.rounded() { seeds.append([Int(x), Int(y)]) }
        }
        if seeds.isEmpty { continue }
        entries.append(InfectionEntry(id: id, strokeId: sid, layerId: lid, seeds: seeds, born: born, reached: reached, infected: Int(infected)))
    }
    return InfectionState(clock: clock, next: Int(next), entries: entries)
}

private func hexColour(_ hex: String) -> (Int, Int, Int) {
    let h = Array(hex.hasPrefix("#") ? hex.dropFirst() : Substring(hex))
    func part(_ i: Int) -> Int { i + 2 <= h.count ? Int(String(h[i ..< i + 2]), radix: 16) ?? 0 : 0 }
    return (part(0), part(2), part(4))
}

/// An outbreak as a panel shows it.
public struct InfectionSummary: Equatable, Sendable {
    public var id: String
    public var strokeId: String
    /// What infected paint shifts toward (#rrggbb).
    public var colour: String
    public var reach: Double
    public var reached: Double
    public var infected: Int
    public var spent: Bool
}

// MARK: - Controller

extension PaintEditorController {
    /// `next` with its outbreaks brought up to date for one undo step from `base` (`withInfection` in `controller.ts`).
    func withInfection(_ label: String, _ next: PaintDocumentState, base: PaintDocumentState) -> PaintDocumentState {
        let state = next.infection
        let known = Set(base.strokes.map(\.id))
        let born = next.strokes.filter { !known.contains($0.id) && $0.brush.infection != nil }
        if (state?.entries.isEmpty ?? true) && born.isEmpty { return next }
        let clock = state?.clock ?? 0
        var idNext = state?.next ?? 1
        var strokes: [String: RecordedStroke] = [:]
        for s in next.strokes { strokes[s.id] = s }
        var entries: [InfectionEntry] = []
        for e in state?.entries ?? [] {
            guard strokes[e.strokeId]?.brush.infection != nil, let layer = findLayer(next.layers, e.layerId)?.layer, layer.isPixel else { continue }
            if label == "Clear layer", let old = findLayer(base.layers, e.layerId)?.layer, old.isPixel, old.pixelSurface !== layer.pixelSurface { continue }
            entries.append(e)
        }
        for s in born {
            guard entries.count < MAX_INFECTIONS, let layer = findLayer(next.layers, s.layerId)?.layer, layer.isPixel else { continue }
            let seeds = infectionSeeds(s.points)
            if seeds.isEmpty { continue }
            entries.append(InfectionEntry(id: "i\(idNext)", strokeId: s.id, layerId: s.layerId, seeds: seeds, born: clock, reached: 0, infected: 0))
            idNext += 1
        }
        let updated = InfectionState(clock: clock, next: idNext, entries: entries)
        if let state, state == updated { return next }
        return next.with { $0.infection = updated }
    }

    private func infectionSettings(_ e: InfectionEntry) -> (stroke: RecordedStroke, settings: InfectionSettings)? {
        guard let s = doc.strokes.first(where: { $0.id == e.strokeId }), let i = s.brush.infection else { return nil }
        return (s, i)
    }

    private func describeInfection(_ e: InfectionEntry) -> JSONValue {
        let found = infectionSettings(e)
        let reach = found.map { Double($0.settings.reach) } ?? e.reached
        let end = found.map { infectionEnd($0.settings) } ?? e.reached
        return [
            "id": .string(e.id), "strokeId": .string(e.strokeId), "layerId": .string(e.layerId), "colour": .string(found?.stroke.color ?? "#000000"),
            "rate": .number(found?.settings.rate ?? 0), "reach": .number(reach), "reached": .number(Swift.min(e.reached, reach)), "infected": .number(Double(e.infected)),
            "state": .string(e.reached >= end ? "spent" : "spreading"),
        ]
    }

    /// The outbreaks the painting watches and the infection clock (`list_infections`).
    public func listInfections() -> JSONObject {
        guard let state = doc.infection else { return ["clock": .number(0), "infections": .array([])] }
        return ["clock": .number(state.clock), "infections": .array(state.entries.map(describeInfection))]
    }

    /// The watched outbreaks (nil before any started).
    public var infectionState: InfectionState? { doc.infection }

    /// The outbreaks as a panel shows them: id, stroke, colour, how far the front has gone and whether it is spent.
    public func infectionSummaries() -> [InfectionSummary] {
        (doc.infection?.entries ?? []).map { e in
            let found = infectionSettings(e)
            let reach = found.map { Double($0.settings.reach) } ?? e.reached
            let end = found.map { infectionEnd($0.settings) } ?? e.reached
            return InfectionSummary(id: e.id, strokeId: e.strokeId, colour: found?.stroke.color ?? "#000000", reach: reach, reached: Swift.min(e.reached, reach), infected: e.infected, spent: e.reached >= end)
        }
    }

    /// Whether an outbreak is still spreading.
    public var hasSpreadingInfection: Bool {
        doc.infection?.entries.contains { e in infectionSettings(e).map { e.reached < infectionEnd($0.settings) } ?? false } ?? false
    }

    /**
     * Moves the infection clock on by `seconds` (above 0, at most `MAX_INFECTION_ADVANCE`, default 1):
     * each outbreak still spreading moves out through the paint on its layer. Not an undo step.
     */
    @discardableResult
    public func advanceInfection(seconds secondsIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before advancing infection paint.") }
        let seconds = secondsIn ?? 1
        if !(seconds.isFinite && seconds > 0 && seconds <= MAX_INFECTION_ADVANCE) {
            throw PaintEditorError("seconds \(jsText(seconds)) is out of range; use simulated seconds above 0, at most \(jsText(MAX_INFECTION_ADVANCE)).")
        }
        guard let state = doc.infection, hasSpreadingInfection else {
            return ["seconds": .number(seconds), "clock": .number(doc.infection?.clock ?? 0), "spread": .array([]), "skipped": .array([]), "spreading": .number(0), "bounds": .null]
        }
        let clock = iRound4(state.clock + seconds)
        var layers = doc.layers
        var bounds: RasterRect? = nil
        var spread: [JSONValue] = []
        var skipped: [JSONValue] = []
        let cw = doc.canvas.width, ch = doc.canvas.height
        var entries: [InfectionEntry] = []
        for e in state.entries {
            guard let (stroke, settings) = infectionSettings(e), e.reached < infectionEnd(settings), let layer = findLayer(layers, e.layerId)?.layer, layer.isPixel else {
                entries.append(e)
                continue
            }
            let locked = isLayerLocked(layer.locks, .pixels)
            if locked || wet.isWet(layer.id) {
                skipped.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "reason": .string(locked ? "its layer \"\(layer.name)\" is locked" : "its layer \"\(layer.name)\" has wet paint")])
                entries.append(e)
                continue
            }
            var next = e
            let reached = infectionReach(settings, e.born, clock)
            next.reached = reached
            let from = infectionLimit(e.reached)
            let to = infectionLimit(reached)
            if to <= from {
                entries.append(next)
                continue
            }
            let pad = to / 3 + settings.jump + 1
            var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
            for s in e.seeds {
                x0 = Swift.min(x0, s[0]); y0 = Swift.min(y0, s[1]); x1 = Swift.max(x1, s[0]); y1 = Swift.max(y1, s[1])
            }
            let rx = Swift.max(0, x0 - pad)
            let ry = Swift.max(0, y0 - pad)
            let rw = Swift.min(cw, x1 + pad + 1) - rx
            let rh = Swift.min(ch, y1 + pad + 1) - ry
            if rw <= 0 || rh <= 0 {
                entries.append(next)
                continue
            }
            let off = layer.pixelOffset
            let local = RasterRect(x: rx - off.x, y: ry - off.y, width: rw, height: rh)
            var pixels = readRegion(layer.pixelSurface, local)
            let seeds = e.seeds.map { [$0[0] - rx, $0[1] - ry] }
            let r = spreadInfection(&pixels, rw, rh, seeds, settings.jump, from, to, hexColour(stroke.color), settings.strength,
                                    chaos: InfectionChaos(amount: settings.chaos, seed: stroke.seed, x: rx, y: ry, reachLimit: infectionLimit(Double(settings.reach))))
            let box = r.changed.map { RasterRect(x: rx + $0.x, y: ry + $0.y, width: $0.width, height: $0.height) }
            if box != nil {
                let surface = writeRegion(layer.pixelSurface, local, pixels)
                layers = mapLayer(layers, layer.id) { $0.withSurface(surface) }
                bounds = unionRectOpt(bounds, box)
            }
            spread.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "reached": .number(Swift.min(reached, Double(settings.reach))), "infected": .number(Double(r.reached)), "bounds": rectJSON(box)])
            next.infected = e.infected + r.reached
            entries.append(next)
        }
        documentRevision += 1
        doc = doc.with {
            $0.layers = layers
            $0.infection = InfectionState(clock: clock, next: state.next, entries: entries)
        }
        emit()
        let spreading = entries.filter { e in infectionSettings(e).map { e.reached < infectionEnd($0.settings) } ?? false }.count
        return ["seconds": .number(seconds), "clock": .number(clock), "spread": .array(spread), "skipped": .array(skipped), "spreading": .number(Double(spreading)), "bounds": rectJSON(bounds)]
    }

    /// Cures outbreaks (these ids, or all) so they stop spreading. One undo step when any were cured.
    public func cureInfection(ids: [String]? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before curing infection paint.") }
        let entries = doc.infection?.entries ?? []
        if let ids {
            if ids.isEmpty { throw PaintEditorError("ids is empty; give infection ids from list_infections, or leave ids out to cure all.") }
            for id in ids where !entries.contains(where: { $0.id == id }) {
                throw PaintEditorError(entries.isEmpty ? "Unknown infection id \"\(id)\": the painting has no infection paint." : "Unknown infection id \"\(id)\". Call list_infections for the ids.")
            }
        }
        let cured = entries.filter { ids == nil || ids!.contains($0.id) }
        guard var state = doc.infection, !cured.isEmpty else { return ["cured": .array([]), "remaining": .number(Double(entries.count))] }
        let names = Set(cured.map(\.id))
        state.entries = entries.filter { !names.contains($0.id) }
        commit(cured.count == 1 ? "Cure infection" : "Cure infections", doc.with { $0.infection = state })
        return ["cured": .array(cured.map { .string($0.id) }), "remaining": .number(Double(state.entries.count))]
    }

    /// One frame of the infection clock (`playInfection` in TS): about four ticks a second while outbreaks spread.
    func stepLiveInfection(dt: Double, speed: Double, acc: inout Double) -> Bool {
        guard hasSpreadingInfection else {
            acc = 0
            return false
        }
        if liveStroke != nil || grouping != nil || previewing { return false }
        acc = Swift.min(MAX_INFECTION_ADVANCE, acc + dt * speed)
        if acc < 0.25 { return false }
        let seconds = acc
        acc = 0
        do {
            try advanceInfection(seconds: seconds)
            return true
        } catch {
            acc = seconds
            return false
        }
    }
}

/// The handlers of the infection tools (`infection-tools.ts`).
func paintInfectionHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_infections"] = { _ in .object(c.listInfections()) }
    h["advance_infection"] = { a in
        let x = try AdvanceInfectionArguments(a)
        return .object(try c.advanceInfection(seconds: x.seconds))
    }
    h["cure_infection"] = { a in
        let x = try CureInfectionArguments(a)
        return .object(try c.cureInfection(ids: x.ids))
    }
    return h
}
