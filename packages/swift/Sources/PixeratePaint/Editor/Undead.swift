import Foundation
import PixerateCore
import PixerateRaster

/**
 * Undead paint (#834, `paint-editor/undead.ts` and the controller's undead section): erase a stroke
 * laid with an `undead` brush, or paint over it, and after `rise` simulated seconds it seeps back
 * through whatever covered it, fainter by `fade` each time, until its `lives` run out or it is
 * sealed. It seeps back unevenly, as living paint grows (`chaos`, `undeadReturnPieces`): fragments
 * grown from seed points along the old path, wandering off it, with thin tendrils, seeded per return.
 *
 * Every undead stroke is watched (`doc.undead`): a later undo step that changes the pixels in its
 * bounds schedules a rise on the undead clock (so undoing the erase cancels it). `advanceUndead`
 * repaints the due strokes as new recorded strokes, without an undo step.
 */

/// The engines whose strokes can be undead.
public let UNDEAD_ENGINES = ["dab", "mixer", "impasto", "particle", "bristle"]
/// At most this many undead strokes are watched on a painting.
public let MAX_UNDEAD = 64
/// The most simulated seconds one `advanceUndead` call moves the clock.
public let MAX_UNDEAD_ADVANCE = 120.0

/// A brush's undead settings (engine form, every field present).
public struct UndeadSettings: Equatable, Sendable {
    /// Simulated seconds after the stroke is erased or covered before it seeps back, 0.5..60.
    public var rise: Double
    /// Opacity each return loses against the stroke, 0..0.9.
    public var fade: Double
    /// How many times it comes back, 1..9.
    public var lives: Int
    /// How unevenly it seeps back, 0..1: 0 comes back as an exact copy of the stroke.
    public var chaos: Double

    public init(rise: Double = 5, fade: Double = 0.25, lives: Int = 3, chaos: Double = 0.5) {
        self.rise = rise
        self.fade = fade
        self.lives = lives
        self.chaos = chaos
    }

    public var json: JSONValue { ["rise": .number(rise), "fade": .number(fade), "lives": .number(Double(lives)), "chaos": .number(chaos)] }
}

public let DEFAULT_UNDEAD = UndeadSettings()

private func uRound4(_ v: Double) -> Double { JS.round(v * 10000) / 10000 }

/// Undead settings with every field in range (`base` fills the missing ones).
public func normalizeUndead(_ raw: JSONObject, _ base: UndeadSettings = DEFAULT_UNDEAD) -> UndeadSettings {
    UndeadSettings(
        rise: uRound4(rangeValue(raw["rise"], 0.5, 60, base.rise)),
        fade: uRound4(rangeValue(raw["fade"], 0, 0.9, base.fade)),
        lives: Int(JS.round(rangeValue(raw["lives"], 1, 9, Double(base.lives)))),
        chaos: uRound4(rangeValue(raw["chaos"], 0, 1, base.chaos))
    )
}

func readUndead(_ raw: JSONValue?, _ base: UndeadSettings?) -> UndeadSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeUndead(r, base ?? DEFAULT_UNDEAD)
}

/// How strong return `n` (1-based) is against the stroke: its opacity factor, `(1 - fade)^n`.
public func undeadStrength(_ u: UndeadSettings, _ n: Int) -> Double {
    uRound4(Foundation.pow(1 - u.fade, Double(n)))
}

/// One stroke a return paints: a fragment of the old path, or a tendril off it (`UndeadPiece` in TS).
public struct UndeadPiece: Equatable, Sendable {
    /// `fragment` or `tendril`.
    public var kind: String
    public var points: [PenPoint]
    /// The tip size against the stroke's (1 for fragments).
    public var size: Double
    /// The stroke's portal exits, re-indexed to these points (tendrils open none).
    public var exits: [PortalExit]
}

/// The most samples one piece of a return has.
private let MAX_PIECE_POINTS = 256

/// The seed of return `n` of a stroke painted with `seed`.
public func undeadReturnSeed(_ seed: Int, _ n: Int) -> UInt32 {
    cultureHash32(UInt32(truncatingIfNeeded: seed) ^ (UInt32(truncatingIfNeeded: n) &* 0x27d4_eb2d))
}

/// A number in [0, 1) from the return's seed and two keys.
private func uRnd(_ seed: UInt32, _ a: Int, _ b: Int) -> Double {
    Double(cultureHash32(seed ^ (UInt32(truncatingIfNeeded: a + 1) &* 0x9e37_79b1) ^ (UInt32(truncatingIfNeeded: b + 1) &* 0x85eb_ca6b))) / 4_294_967_296
}

/// Smooth value noise in -1..1 along `u`, keyed by `key`.
private func uNoise(_ seed: UInt32, _ key: Int, _ u: Double) -> Double {
    let j = Foundation.floor(u)
    let f = u - j
    let a = uRnd(seed, key, Int(j)) * 2 - 1
    let b = uRnd(seed, key, Int(j) + 1) * 2 - 1
    return a + (b - a) * (f * f * (3 - 2 * f))
}

private func uLerp(_ a: Double?, _ b: Double?, _ f: Double) -> Double? {
    guard let va = a else { return nil }
    guard let vb = b else { return va }
    return va + (vb - va) * f
}

private func uLerpPoint(_ a: PenPoint, _ b: PenPoint, _ f: Double) -> PenPoint {
    PenPoint(x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, pressure: uLerp(a.pressure, b.pressure, f), t: uLerp(a.t, b.t, f), tiltX: uLerp(a.tiltX, b.tiltX, f), tiltY: uLerp(a.tiltY, b.tiltY, f), altitude: uLerp(a.altitude, b.altitude, f), azimuth: uLerp(a.azimuth, b.azimuth, f), twist: uLerp(a.twist, b.twist, f))
}

/// The path a stroke's dabs follow (the engine's pen smoothing, then its catch-up to the last raw sample).
public func undeadSmoothedPath(_ points: [PenPoint], _ smoothing: Double, _ pressureSmoothing: Double) -> [PenPoint] {
    let a = 1 - Swift.min(0.95, Swift.max(0, smoothing))
    let ap = 1 - Swift.min(0.95, Swift.max(0, pressureSmoothing))
    func pr(_ p: PenPoint) -> Double { p.pressure.map { $0.isFinite ? Swift.min(1, Swift.max(0, $0)) : 1 } ?? 1 }
    var out: [PenPoint] = []
    var x = 0.0, y = 0.0, pressure = 1.0
    for (i, p) in points.enumerated() {
        if i == 0 {
            x = p.x
            y = p.y
            pressure = pr(p)
            out.append(p)
            continue
        }
        x = x + (p.x - x) * a
        y = y + (p.y - y) * a
        pressure = pressure + (pr(p) - pressure) * ap
        var q = p
        q.x = x
        q.y = y
        q.pressure = pressure
        out.append(q)
    }
    if points.count > 1, let last = points.last, last.x != x || last.y != y {
        var q = last
        q.pressure = pressure
        out.append(q)
    }
    return out
}

/// The strokes one return of an undead stroke paints (`undeadReturnPieces` in TS, number for number).
public func undeadReturnPieces(_ points: [PenPoint], size: Double, chaos: Double, seed: Int, n: Int, exits: [PortalExit] = []) -> [UndeadPiece] {
    if !(chaos > 0) || points.isEmpty { return [UndeadPiece(kind: "fragment", points: points, size: 1, exits: exits)] }
    let rs = undeadReturnSeed(seed, n)
    let tip = Swift.max(1, size)
    let count = points.count
    var cum = [Double](repeating: 0, count: count)
    var dirs: [(Double, Double)?] = []
    for i in 1..<Swift.max(1, count) {
        let dx = points[i].x - points[i - 1].x
        let dy = points[i].y - points[i - 1].y
        let len = (dx * dx + dy * dy).squareRoot()
        cum[i] = cum[i - 1] + len
        dirs.append(len > 0 ? (dx / len, dy / len) : nil)
    }
    if dirs.count > 1 {
        for i in 1..<dirs.count where dirs[i] == nil { dirs[i] = dirs[i - 1] }
        for i in stride(from: dirs.count - 2, through: 0, by: -1) where dirs[i] == nil { dirs[i] = dirs[i + 1] }
    }
    let total = cum[count - 1]
    if !(total > 0) {
        let ox = (uRnd(rs, 0, 0) * 2 - 1) * chaos * tip * 0.25
        let oy = (uRnd(rs, 0, 1) * 2 - 1) * chaos * tip * 0.25
        return [UndeadPiece(kind: "fragment", points: points.map { var q = $0; q.x = $0.x + ox; q.y = $0.y + oy; return q }, size: 1, exits: exits)]
    }
    func at(_ a: Double) -> (p: PenPoint, d: (Double, Double)) {
        var i = 0
        while i < count - 2 && cum[i + 1] < a { i += 1 }
        let seg = cum[i + 1] - cum[i]
        let f = seg > 0 ? Swift.min(1, Swift.max(0, (a - cum[i]) / seg)) : 0
        return (uLerpPoint(points[i], points[i + 1], f), dirs[i] ?? (1, 0))
    }
    let k = Swift.min(5, Swift.max(1, Int(Foundation.floor(total / (4 * tip))) + 1))
    let span = total / Double(k)
    var seeds: [Double] = []
    for i in 0..<k { seeds.append(Swift.min(total, Swift.max(0, (Double(i) + 0.5) * span + (uRnd(rs, i, 0) - 0.5) * span * 0.5 * chaos))) }
    let step = Swift.max(1, tip * 0.5)
    let amp = chaos * tip * 0.4
    let wavelength = tip * 2
    var pieces: [UndeadPiece] = []
    for i in 0..<k {
        let s = seeds[i]
        let back = i == 0 ? s : s - (seeds[i - 1] + s) / 2
        let ahead = i == k - 1 ? total - s : (s + seeds[i + 1]) / 2 - s
        let lo = Swift.max(0, s - back * (1 + chaos * (0.5 * uRnd(rs, i, 1) - 0.2)))
        let hi = Swift.min(total, s + ahead * (1 + chaos * (0.5 * uRnd(rs, i, 2) - 0.2)))
        let m = Swift.min(MAX_PIECE_POINTS - 1, Swift.max(1, Int(Foundation.ceil((hi - lo) / step))))
        var out: [PenPoint] = []
        var arcs: [Double] = []
        for q in 0...m {
            let a = lo + ((hi - lo) * Double(q)) / Double(m)
            let (p, d) = at(a)
            let off = amp * uNoise(rs, 100 + i, a / wavelength)
            var r = p
            r.x = p.x - d.1 * off
            r.y = p.y + d.0 * off
            out.append(r)
            arcs.append(a)
        }
        var moved: [PortalExit] = []
        for e in exits {
            let from = cum[Swift.min(count - 1, Swift.max(0, e.from))]
            if from > hi { continue }
            var j = 0
            while j < arcs.count - 1 && arcs[j] < from { j += 1 }
            var x = e
            x.from = j
            moved.append(x)
        }
        pieces.append(UndeadPiece(kind: "fragment", points: out, size: 1, exits: moved))
    }
    let tendrils = Int(Foundation.floor(chaos * Double(k + 1) + 0.5))
    for j in 0..<tendrils {
        let (p, d) = at(uRnd(rs, 200 + j, 0) * total)
        let side: Double = uRnd(rs, 200 + j, 1) < 0.5 ? -1 : 1
        let along = (uRnd(rs, 200 + j, 2) * 2 - 1) * 0.8
        var dx = -d.1 * side + d.0 * along
        var dy = d.0 * side + d.1 * along
        var len = (dx * dx + dy * dy).squareRoot()
        dx /= len
        dy /= len
        let reach = tip * (0.6 + uRnd(rs, 200 + j, 3)) * (0.5 + chaos)
        let steps = 5
        var out = [PenPoint(x: p.x, y: p.y, pressure: p.pressure)]
        var x = p.x
        var y = p.y
        for q in 1...steps {
            let turn = (uRnd(rs, 200 + j, 10 + q) * 2 - 1) * 0.6 * chaos
            let nx = dx - dy * turn
            let ny = dy + dx * turn
            len = (nx * nx + ny * ny).squareRoot()
            dx = nx / len
            dy = ny / len
            x += (dx * reach) / Double(steps)
            y += (dy * reach) / Double(steps)
            out.append(PenPoint(x: x, y: y, pressure: p.pressure))
        }
        pieces.append(UndeadPiece(kind: "tendril", points: out, size: 0.4, exits: []))
    }
    return pieces
}

/// One watched undead stroke.
public struct UndeadEntry: Equatable, Sendable {
    /// `u1`, `u2`, …
    public var id: String
    public var strokeId: String
    public var layerId: String
    /// What the stroke painted, document px: a change here disturbs it.
    public var bounds: RasterRect
    /// How many times it has come back.
    public var risen: Int
    /// When it rises on the undead clock; nil while it rests undisturbed.
    public var at: Double?

    public var json: JSONObject {
        ["id": .string(id), "strokeId": .string(strokeId), "layerId": .string(layerId), "bounds": bounds.json, "risen": .number(Double(risen)), "at": at.map { .number($0) } ?? .null]
    }
}

/// The document's undead clock and the strokes it watches.
public struct UndeadState: Equatable, Sendable {
    public var clock: Double
    public var next: Int
    public var entries: [UndeadEntry]

    public var json: JSONValue { ["clock": .number(clock), "next": .number(Double(next)), "entries": .array(entries.map { .object($0.json) })] }
}

/// Undead state read from JSON, or nil when it is not one.
public func undeadStateFromJSON(_ raw: JSONValue) -> UndeadState? {
    guard let o = raw.objectValue, let clock = o["clock"]?.finite, clock >= 0, let next = o["next"]?.finite, next == next.rounded(), next >= 1, let list = o["entries"]?.arrayValue else { return nil }
    var entries: [UndeadEntry] = []
    for r in list {
        guard entries.count < MAX_UNDEAD, let e = r.objectValue, let id = e["id"]?.stringValue, let sid = e["strokeId"]?.stringValue, let lid = e["layerId"]?.stringValue,
              let b = e["bounds"]?.objectValue, let x = b["x"]?.finite, let y = b["y"]?.finite, let w = b["width"]?.finite, let h = b["height"]?.finite, w > 0, h > 0,
              let risen = e["risen"]?.finite, risen == risen.rounded(), risen >= 0 else { continue }
        entries.append(UndeadEntry(id: id, strokeId: sid, layerId: lid, bounds: RasterRect(x: Int(x), y: Int(y), width: Int(w), height: Int(h)), risen: Int(risen), at: e["at"]?.finite))
    }
    return UndeadState(clock: clock, next: Int(next), entries: entries)
}

/// An entry as the tools describe it.
func describeUndead(_ e: UndeadEntry, clock: Double, lives: Int) -> JSONValue {
    [
        "id": .string(e.id), "strokeId": .string(e.strokeId), "layerId": .string(e.layerId), "bounds": e.bounds.json,
        "risen": .number(Double(e.risen)), "livesLeft": .number(Double(Swift.max(0, lives - e.risen))),
        "state": .string(e.at == nil ? "resting" : "rising"),
        "in": e.at.map { .number(Swift.max(0, uRound4($0 - clock))) } ?? .null,
    ]
}

// MARK: - Controller

extension PaintEditorController {
    /**
     * `next` with its undead watch brought up to date for one undo step from `base` (`withUndead` in
     * `controller.ts`): new undead strokes start being watched; a resting one whose pixels changed is
     * scheduled to rise; one whose layer was cleared or deleted, or whose stroke is gone, rests.
     */
    func withUndead(_ label: String, _ next: PaintDocumentState, base: PaintDocumentState) -> PaintDocumentState {
        let state = next.undead
        let known = Set(base.strokes.map(\.id))
        let born = next.strokes.filter { !known.contains($0.id) && $0.brush.undead != nil }
        if (state?.entries.isEmpty ?? true) && born.isEmpty { return next }
        let clock = state?.clock ?? 0
        var idNext = state?.next ?? 1
        var strokes: [String: RecordedStroke] = [:]
        for s in next.strokes { strokes[s.id] = s }
        var entries: [UndeadEntry] = []
        for e in state?.entries ?? [] {
            guard let stroke = strokes[e.strokeId], let u = stroke.brush.undead, let layer = findLayer(next.layers, e.layerId)?.layer, layer.isPixel, let after = layer.surface else { continue }
            let old = findLayer(base.layers, e.layerId)?.layer
            let before = old.flatMap { $0.isPixel ? $0.pixelSurface : nil }
            let changed = before != nil && before! !== after
            if changed && label == "Clear layer" { continue }
            if e.at == nil, changed, undeadDisturbed(before!, after, e.bounds, layer.pixelOffset) {
                var moved = e
                moved.at = uRound4(clock + u.rise)
                entries.append(moved)
            } else {
                entries.append(e)
            }
        }
        for s in born {
            if entries.count >= MAX_UNDEAD { break }
            let pad = Foundation.ceil(s.brush.tip.size / 2) + 1
            let b = strokeBounds(s.points)
            let x = Int(Foundation.floor(b.x - pad))
            let y = Int(Foundation.floor(b.y - pad))
            entries.append(UndeadEntry(id: "u\(idNext)", strokeId: s.id, layerId: s.layerId, bounds: RasterRect(x: x, y: y, width: Int(Foundation.ceil(b.x + b.width + pad)) - x, height: Int(Foundation.ceil(b.y + b.height + pad)) - y), risen: 0, at: nil))
            idNext += 1
        }
        let updated = UndeadState(clock: clock, next: idNext, entries: entries)
        if let state, state == updated { return next }
        return next.with { $0.undead = updated }
    }

    /// Whether a surface's pixels changed within `bounds` (document px; the layer sits at `offset`).
    private func undeadDisturbed(_ before: TiledSurface, _ after: TiledSurface, _ bounds: RasterRect, _ offset: LayerOffset) -> Bool {
        let box = RasterRect(x: bounds.x - offset.x, y: bounds.y - offset.y, width: bounds.width, height: bounds.height)
        return readRegion(before, box) != readRegion(after, box)
    }

    /// The undead strokes the painting watches and the undead clock (`list_undead`).
    public func listUndead() -> JSONObject {
        guard let state = doc.undead else { return ["clock": .number(0), "undead": .array([])] }
        let list: [JSONValue] = state.entries.map { e in
            let lives = doc.strokes.first(where: { $0.id == e.strokeId })?.brush.undead?.lives ?? e.risen
            return describeUndead(e, clock: state.clock, lives: lives)
        }
        return ["clock": .number(state.clock), "undead": .array(list)]
    }

    /// The watched undead strokes (nil before any was laid).
    public var undeadState: UndeadState? { doc.undead }

    /**
     * Moves the undead clock on by `seconds` (above 0, at most `MAX_UNDEAD_ADVANCE`, default 1) and
     * brings back the due strokes, fainter by their fade, as new recorded strokes. Not an undo step.
     */
    @discardableResult
    public func advanceUndead(seconds secondsIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before advancing undead paint.") }
        let seconds = secondsIn ?? 1
        if !(seconds.isFinite && seconds > 0 && seconds <= MAX_UNDEAD_ADVANCE) {
            throw PaintEditorError("seconds \(jsText(seconds)) is out of range; use simulated seconds above 0, at most \(jsText(MAX_UNDEAD_ADVANCE)).")
        }
        guard let state = doc.undead, state.entries.contains(where: { $0.at != nil }) else {
            return ["seconds": .number(seconds), "clock": .number(doc.undead?.clock ?? 0), "risen": .array([]), "skipped": .array([]), "rising": .number(0), "bounds": .null]
        }
        let clock = uRound4(state.clock + seconds)
        var d = doc
        var bounds: RasterRect? = nil
        var risen: [JSONValue] = []
        var skipped: [JSONValue] = []
        let order = Dictionary(uniqueKeysWithValues: state.entries.enumerated().map { ($1.id, $0) })
        let due = state.entries.filter { $0.at != nil && $0.at! <= clock }.sorted { $0.at! != $1.at! ? $0.at! < $1.at! : order[$0.id]! < order[$1.id]! }
        var done: [String: UndeadEntry?] = [:]
        for e in due {
            let stroke = d.strokes.first(where: { $0.id == e.strokeId })
            let layer = stroke.flatMap { findLayer(d.layers, $0.layerId)?.layer }
            guard let s = stroke, let u = s.brush.undead, let l = layer, l.isPixel, !isLayerLocked(l.locks, .pixels) else {
                let locked = stroke?.brush.undead != nil && layer != nil && layer!.isPixel
                let reason = locked ? "its layer \"\(layer!.name)\" is locked" : stroke == nil ? "its stroke is gone" : "its layer \"\(stroke!.layerId)\" is gone"
                skipped.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "reason": .string(reason)])
                done[e.id] = locked ? .some(e) : .some(nil)
                continue
            }
            let n = e.risen + 1
            // It seeps back in pieces grown from seed points along the path (one piece, the stroke itself, at chaos 0).
            let smooth = u.chaos > 0 && (s.brush.tip.smoothing > 0 || s.brush.pressureSmoothing > 0)
            let path = smooth ? undeadSmoothedPath(s.points, s.brush.tip.smoothing, s.brush.pressureSmoothing) : s.points
            let pieces = undeadReturnPieces(path, size: s.brush.tip.size, chaos: u.chaos, seed: s.seed, n: n, exits: s.portalExits ?? [])
            var ids: [String] = []
            var riseBounds: RasterRect? = nil
            for (p, piece) in pieces.enumerated() {
                var tip = s.brush.tip.json.objectValue!
                tip["opacity"] = .number(s.brush.tip.opacity * undeadStrength(u, n))
                if piece.size != 1 { tip["size"] = .number(s.brush.tip.size * piece.size) }
                if smooth { tip["smoothing"] = .number(0) }
                var raw: JSONObject = ["tip": .object(tip), "undead": .null, "echo": .null, "gravity": .null, "shy": .null, "infection": .null, "elastic": .null]
                if smooth { raw["pressureSmoothing"] = .number(0) }
                var i = PaintStrokeInit(layerId: s.layerId, color: s.color, brush: nil, seed: s.seed + n + 7919 * p, copies: s.copies ?? [])
                i.fixedBrush = normalizePaintBrush(raw, s.brush)
                i.portalExits = piece.exits
                i.stencils = false
                i.maskStencils = s.stencils ?? []
                i.deposit = .some(s.deposit)
                if let eff = s.effect { i.paint = eff.json } else if let pt = s.paint { i.paint = pt.json }
                if let load = s.load { i.load = load }
                let run = try runStroke(d, i, piece.points)
                d = run.doc
                if let id = run.result.strokeId { ids.append(id) }
                riseBounds = unionRectOpt(riseBounds, run.result.bounds)
            }
            bounds = unionRectOpt(bounds, riseBounds)
            risen.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "n": .number(Double(n)), "riseStrokeId": ids.first.map { .string($0) } ?? .null, "riseStrokeIds": .array(ids.map { .string($0) }), "bounds": rectJSON(riseBounds)])
            var after = e
            after.risen = n
            after.at = nil
            done[e.id] = n >= u.lives ? .some(nil) : .some(after)
        }
        var entries: [UndeadEntry] = []
        for e in state.entries {
            if let r = done[e.id] {
                if let kept = r { entries.append(kept) }
            } else {
                entries.append(e)
            }
        }
        documentRevision += 1
        doc = d.with { $0.undead = UndeadState(clock: clock, next: state.next, entries: entries) }
        emit()
        return ["seconds": .number(seconds), "clock": .number(clock), "risen": .array(risen), "skipped": .array(skipped), "rising": .number(Double(entries.filter { $0.at != nil }.count)), "bounds": rectJSON(bounds)]
    }

    /// Seals undead strokes (these ids, or all) so they rest for good. One undo step when any were sealed.
    public func sealUndead(ids: [String]? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before sealing undead paint.") }
        let entries = doc.undead?.entries ?? []
        if let ids {
            if ids.isEmpty { throw PaintEditorError("ids is empty; give undead ids from list_undead, or leave ids out to seal all.") }
            for id in ids where !entries.contains(where: { $0.id == id }) {
                throw PaintEditorError(entries.isEmpty ? "Unknown undead id \"\(id)\": the painting has no undead paint." : "Unknown undead id \"\(id)\". Call list_undead for the ids.")
            }
        }
        let sealed = entries.filter { ids == nil || ids!.contains($0.id) }
        guard var state = doc.undead, !sealed.isEmpty else { return ["sealed": .array([]), "remaining": .number(Double(entries.count))] }
        let names = Set(sealed.map(\.id))
        state.entries = entries.filter { !names.contains($0.id) }
        commit(sealed.count == 1 ? "Seal undead paint" : "Seal undead paints", doc.with { $0.undead = state })
        return ["sealed": .array(sealed.map { .string($0.id) }), "remaining": .number(Double(state.entries.count))]
    }

    /// Whether an undead stroke is rising on the undead clock.
    public var hasRisingUndead: Bool { doc.undead?.entries.contains(where: { $0.at != nil }) ?? false }

    /// One frame of the undead clock (`playUndead` in TS). Returns true when strokes came back.
    func stepLiveUndead(dt: Double, speed: Double, acc: inout Double) -> Bool {
        guard let state = doc.undead, let first = state.entries.compactMap(\.at).min() else {
            acc = 0
            return false
        }
        if liveStroke != nil || grouping != nil || previewing { return false }
        acc = Swift.min(MAX_UNDEAD_ADVANCE, acc + dt * speed)
        if state.clock + acc < first { return false }
        let seconds = acc
        acc = 0
        do {
            try advanceUndead(seconds: seconds)
            return true
        } catch {
            acc = seconds
            return false
        }
    }
}

/// The handlers of the undead tools (`undead-tools.ts`).
func paintUndeadHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_undead"] = { _ in .object(c.listUndead()) }
    h["advance_undead"] = { a in
        let x = try AdvanceUndeadArguments(a)
        return .object(try c.advanceUndead(seconds: x.seconds))
    }
    h["seal_undead"] = { a in
        let x = try SealUndeadArguments(a)
        return .object(try c.sealUndead(ids: x.ids))
    }
    return h
}
