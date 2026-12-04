import Foundation
import PixerateCore
import PixerateRaster

/**
 * Echo paint (#838, `paint-editor/echo.ts` and the controller's echo section): a stroke that
 * repeats itself. After `delay` simulated seconds a copy of the stroke paints itself, then another,
 * up to `count` echoes, each smaller and fainter by `decay` and moved further by the drift.
 *
 * The stroke's commit schedules its echoes on the document's echo clock (`doc.echoes`, in the same
 * undo step); `advanceEchoes` moves the clock on and paints the ones that are due. Time passing is
 * never an undo step. Each echo is the recorded stroke replayed through the echo's transform with a
 * weaker brush, so only the schedule is saved.
 */

/// The engines whose strokes can echo.
public let ECHO_ENGINES = ["dab", "mixer", "particle", "bristle", "impasto"]
/// At most this many echoes wait on a painting at once.
public let MAX_PENDING_ECHOES = 64
/// The most simulated seconds one `advanceEchoes` call moves the clock.
public let MAX_ECHO_ADVANCE = 120.0

/// A brush's echo settings (engine form, every field present).
public struct EchoSettings: Equatable, Sendable {
    /// How many echoes follow the stroke, 1..8.
    public var count: Int
    /// Simulated seconds between echoes, 0.1..10.
    public var delay: Double
    /// How much size and opacity each echo loses against the one before, 0..0.9.
    public var decay: Double
    /// How far each echo moves right / down of the one before, px.
    public var dx: Double
    public var dy: Double
    /// How far each echo turns against the one before, degrees clockwise.
    public var rotate: Double
    /// How much each echo grows against the one before.
    public var scale: Double

    public init(count: Int = 3, delay: Double = 1, decay: Double = 0.3, dx: Double = 16, dy: Double = 16, rotate: Double = 0, scale: Double = 1) {
        self.count = count
        self.delay = delay
        self.decay = decay
        self.dx = dx
        self.dy = dy
        self.rotate = rotate
        self.scale = scale
    }

    public var json: JSONValue {
        ["count": .number(Double(count)), "delay": .number(delay), "decay": .number(decay), "dx": .number(dx), "dy": .number(dy), "rotate": .number(rotate), "scale": .number(scale)]
    }
}

public let DEFAULT_ECHO = EchoSettings()

private func echoRound4(_ v: Double) -> Double { JS.round(v * 10000) / 10000 }

/// Echo settings with every field in range (`base` fills the missing ones).
public func normalizeEcho(_ raw: JSONObject, _ base: EchoSettings = DEFAULT_ECHO) -> EchoSettings {
    EchoSettings(
        count: Int(JS.round(rangeValue(raw["count"], 1, 8, Double(base.count)))),
        delay: echoRound4(rangeValue(raw["delay"], 0.1, 10, base.delay)),
        decay: echoRound4(rangeValue(raw["decay"], 0, 0.9, base.decay)),
        dx: echoRound4(rangeValue(raw["dx"], -500, 500, base.dx)),
        dy: echoRound4(rangeValue(raw["dy"], -500, 500, base.dy)),
        rotate: echoRound4(rangeValue(raw["rotate"], -90, 90, base.rotate)),
        scale: echoRound4(rangeValue(raw["scale"], 0.5, 1.5, base.scale))
    )
}

func readEcho(_ raw: JSONValue?, _ base: EchoSettings?) -> EchoSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeEcho(r, base ?? DEFAULT_ECHO)
}

/// One echo waiting on the echo clock.
public struct PendingEcho: Equatable, Sendable {
    /// `e1`, `e2`, …
    public var id: String
    /// The recorded stroke it repeats.
    public var strokeId: String
    /// Which echo of the stroke it is, 1..count.
    public var n: Int
    /// When it paints, in simulated seconds on the echo clock.
    public var at: Double

    public var json: JSONObject { ["id": .string(id), "strokeId": .string(strokeId), "n": .number(Double(n)), "at": .number(at)] }
}

/// The document's echo clock and the echoes waiting on it.
public struct EchoState: Equatable, Sendable {
    /// Simulated seconds the echo clock has run.
    public var clock: Double
    /// The number of the next echo id.
    public var next: Int
    /// Echoes not yet painted, by time.
    public var pending: [PendingEcho]

    public var json: JSONValue { ["clock": .number(clock), "next": .number(Double(next)), "pending": .array(pending.map { .object($0.json) })] }
}

/// Echo state read from JSON, or nil when it is not one.
public func echoStateFromJSON(_ raw: JSONValue) -> EchoState? {
    guard let r = raw.objectValue, let clock = r["clock"]?.finite, clock >= 0, let next = r["next"]?.finite, next == next.rounded(), next >= 1, let list = r["pending"]?.arrayValue else { return nil }
    var pending: [PendingEcho] = []
    for p in list {
        guard let e = p.objectValue, let id = e["id"]?.stringValue, let sid = e["strokeId"]?.stringValue, let n = e["n"]?.finite, n == n.rounded(), n >= 1, let at = e["at"]?.finite else { continue }
        if pending.count < MAX_PENDING_ECHOES { pending.append(PendingEcho(id: id, strokeId: sid, n: Int(n), at: at)) }
    }
    return EchoState(clock: clock, next: Int(next), pending: pending)
}

/// The map from the stroke to its `n`th echo: the drift step applied `n` times.
public func echoMap(_ echo: EchoSettings, center: (x: Double, y: Double), n: Int) -> Affine {
    let (sin, cos) = dsincos(echo.rotate * Double.pi / 180)
    let a = cos * echo.scale
    let b = sin * echo.scale
    // One step: p ↦ R·S·(p − c) + c + (dx, dy).
    let step: Affine = [a, 0 - b, b, a, center.x + echo.dx - (a * center.x - b * center.y), center.y + echo.dy - (b * center.x + a * center.y)]
    var m: Affine = [1, 0, 0, 1, 0, 0]
    for _ in 0..<Swift.max(0, n) { m = composeAffine(step, m) }
    return m
}

/// How strong echo `n` is against the stroke (its size and opacity factor).
public func echoStrength(_ echo: EchoSettings, _ n: Int) -> Double {
    echoRound4(Foundation.pow(1 - echo.decay, Double(n)))
}

/// The centre of a stroke's points (their mean).
func strokeCenter(_ points: [PenPoint]) -> (x: Double, y: Double) {
    var sx = 0.0, sy = 0.0
    for p in points {
        sx += p.x
        sy += p.y
    }
    return (sx / Double(points.count), sy / Double(points.count))
}

private func echoesJSON(_ list: [PendingEcho]) -> JSONValue { .array(list.map { .object($0.json) }) }

// MARK: - Controller

extension PaintEditorController {
    /**
     * `d` with the echoes of these just-painted strokes scheduled on its echo clock: echo `n` paints
     * `n × delay` simulated seconds from now. Called inside the stroke's own commit.
     */
    func withEchoSchedule(_ d: PaintDocumentState, _ strokeIds: [String]) -> (doc: PaintDocumentState, scheduled: [PendingEcho]) {
        let state = d.echoes ?? EchoState(clock: 0, next: 1, pending: [])
        var scheduled: [PendingEcho] = []
        var next = state.next
        for id in strokeIds {
            guard let stroke = d.strokes.first(where: { $0.id == id }), let echo = stroke.brush.echo, !stroke.points.isEmpty else { continue }
            var n = 1
            while n <= echo.count && state.pending.count + scheduled.count < MAX_PENDING_ECHOES {
                scheduled.append(PendingEcho(id: "e\(next)", strokeId: id, n: n, at: echoRound4(state.clock + echo.delay * Double(n))))
                next += 1
                n += 1
            }
        }
        if scheduled.isEmpty { return (d, scheduled) }
        let order = { (e: PendingEcho) in Int(e.id.dropFirst()) ?? 0 }
        let pending = (state.pending + scheduled).sorted { $0.at != $1.at ? $0.at < $1.at : order($0) < order($1) }
        return (d.with { $0.echoes = EchoState(clock: state.clock, next: next, pending: pending) }, scheduled)
    }

    /// The echo clock and the echoes waiting on it, soonest first, each with the seconds until it paints.
    public func listEchoes() -> JSONObject {
        guard let state = doc.echoes else { return ["clock": .number(0), "pending": .array([])] }
        return [
            "clock": .number(state.clock),
            "pending": .array(state.pending.map { e in
                var o = e.json
                o["in"] = .number(Swift.max(0, echoRound4(e.at - state.clock)))
                return .object(o)
            }),
        ]
    }

    /// The stroke echo `n` of `stroke` paints: moved by the drift `n` times, with a weaker brush that does not echo.
    func echoStroke(_ stroke: RecordedStroke, _ n: Int) -> RecordedStroke? {
        guard let echo = stroke.brush.echo else { return nil }
        var v = varyStroke(stroke, echoMap(echo, center: strokeCenter(stroke.points), n: n))
        let k = echoStrength(echo, n)
        var tip = v.brush.tip.json.objectValue!
        tip["size"] = .number(v.brush.tip.size * k)
        tip["opacity"] = .number(v.brush.tip.opacity * k)
        v.brush = normalizePaintBrush(["tip": .object(tip), "echo": .null, "gravity": .null, "undead": .null, "shy": .null, "infection": .null, "elastic": .null], v.brush)
        v.seed = stroke.seed + n
        return v
    }

    /**
     * Moves the echo clock on by `seconds` simulated seconds (above 0, at most `MAX_ECHO_ADVANCE`,
     * default 1) and paints every echo that falls due. Not an undo step.
     */
    @discardableResult
    public func advanceEchoes(seconds secondsIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before advancing echoes.") }
        let seconds = secondsIn ?? 1
        if !(seconds.isFinite && seconds > 0 && seconds <= MAX_ECHO_ADVANCE) {
            throw PaintEditorError("seconds \(jsText(seconds)) is out of range; use simulated seconds above 0, at most \(jsText(MAX_ECHO_ADVANCE)).")
        }
        guard let state = doc.echoes, !state.pending.isEmpty else {
            return ["seconds": .number(seconds), "clock": .number(doc.echoes?.clock ?? 0), "painted": .array([]), "skipped": .array([]), "pending": .number(0), "bounds": .null]
        }
        let clock = echoRound4(state.clock + seconds)
        let due = state.pending.filter { $0.at <= clock }
        let rest = state.pending.filter { $0.at > clock }
        var d = doc
        var bounds: RasterRect? = nil
        var painted: [JSONValue] = []
        var skipped: [JSONValue] = []
        for e in due {
            let stroke = d.strokes.first(where: { $0.id == e.strokeId })
            let layer = stroke.flatMap { findLayer(d.layers, $0.layerId)?.layer }
            var reason: String? = nil
            if stroke == nil { reason = "its stroke is gone" }
            else if layer == nil || !layer!.isPixel { reason = "its layer \"\(stroke!.layerId)\" is gone" }
            else if isLayerLocked(layer!.locks, .pixels) { reason = "its layer \"\(layer!.name)\" is locked" }
            guard reason == nil, let s = stroke, let echo = echoStroke(s, e.n) else {
                skipped.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "n": .number(Double(e.n)), "reason": .string(reason ?? "its stroke no longer echoes")])
                continue
            }
            var i = PaintStrokeInit(layerId: echo.layerId, color: echo.color, brush: nil, seed: echo.seed, copies: echo.copies ?? [])
            i.fixedBrush = echo.brush
            i.portalExits = echo.portalExits ?? []
            i.stencils = false
            i.maskStencils = echo.stencils ?? []
            i.deposit = .some(echo.deposit)
            if let eff = echo.effect { i.paint = eff.json } else if let p = echo.paint { i.paint = p.json }
            if let load = echo.load { i.load = load }
            let run = try runStroke(d, i, echo.points)
            d = run.doc
            bounds = unionRectOpt(bounds, run.result.bounds)
            painted.append(["id": .string(e.id), "strokeId": .string(e.strokeId), "n": .number(Double(e.n)), "echoStrokeId": run.result.strokeId.map { .string($0) } ?? .null, "bounds": rectJSON(run.result.bounds)])
        }
        // The clock and id counter stay once there are none left, so echo ids are never reused.
        documentRevision += 1
        doc = d.with { $0.echoes = EchoState(clock: clock, next: state.next, pending: rest) }
        emit()
        return ["seconds": .number(seconds), "clock": .number(clock), "painted": .array(painted), "skipped": .array(skipped), "pending": .number(Double(rest.count)), "bounds": rectJSON(bounds)]
    }

    /// Silences waiting echoes: all, or only those of `strokeId` (one undo step when any were silenced).
    public func silenceEchoes(strokeId: String? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before silencing echoes.") }
        if let strokeId, !doc.strokes.contains(where: { $0.id == strokeId }) {
            throw PaintEditorError("No stroke \"\(strokeId)\"; list_echoes names the strokes with echoes waiting.")
        }
        guard let state = doc.echoes else { return ["silenced": .array([]), "pending": .number(0)] }
        let silenced = state.pending.filter { strokeId == nil || $0.strokeId == strokeId }
        if silenced.isEmpty { return ["silenced": .array([]), "pending": .number(Double(state.pending.count))] }
        let ids = Set(silenced.map(\.id))
        let rest = state.pending.filter { !ids.contains($0.id) }
        commit(silenced.count == 1 ? "Silence echo" : "Silence echoes", doc.with { $0.echoes = EchoState(clock: state.clock, next: state.next, pending: rest) })
        return ["silenced": .array(silenced.map { .string($0.id) }), "pending": .number(Double(rest.count))]
    }

    /**
     * Runs the echo clock on the caller's clock (`playEchoes`): the editor view calls the returned
     * player's `tick(now:)` every frame (ms) while it shows the painting.
     */
    public func playEchoes(now: Double, speed: Double = 1) -> PaintEchoPlayer {
        PaintEchoPlayer(self, now: now, speed: speed)
    }

    /// Whether echoes are waiting on the echo clock.
    public var hasPendingEchoes: Bool { !(doc.echoes?.pending.isEmpty ?? true) }

    /// One frame of the echo clock (`tick` in TS `playEchoes`). Returns true when echoes painted.
    func stepLiveEchoes(dt: Double, speed: Double, acc: inout Double) -> Bool {
        guard let state = doc.echoes, let first = state.pending.first else {
            acc = 0
            return false
        }
        if liveStroke != nil || grouping != nil || previewing { return false }
        acc = Swift.min(MAX_ECHO_ADVANCE, acc + dt * speed)
        if state.clock + acc < first.at { return false }
        let seconds = acc
        acc = 0
        do {
            try advanceEchoes(seconds: seconds)
            return true
        } catch {
            acc = seconds
            return false
        }
    }
}

/// The echo clock on a frame clock (`playEchoes` in `controller.ts`), which also runs the undead clock
/// (`playUndead`, #834), the infection clock (#831) and the elastic clock (`playElastic`, #832): call `tick(now:)` every frame with the time in ms.
public final class PaintEchoPlayer {
    private weak var controller: PaintEditorController?
    private var last: Double
    private var acc = 0.0
    private var undeadAcc = 0.0
    private var infectionAcc = 0.0
    private var elasticAcc = 0.0
    private let speed: Double
    public private(set) var stopped = false

    init(_ controller: PaintEditorController, now: Double, speed: Double) {
        self.controller = controller
        last = now
        self.speed = speed
    }

    /// Moves the echo clock to `now` (ms). Returns true when echoes painted this frame.
    @discardableResult
    public func tick(now: Double) -> Bool {
        guard !stopped, let c = controller else { return false }
        let dt = Swift.max(0, Swift.min(0.25, (now - last) / 1000))
        last = now
        let echoed = c.stepLiveEchoes(dt: dt, speed: speed, acc: &acc)
        let risen = c.stepLiveUndead(dt: dt, speed: speed, acc: &undeadAcc)
        let spread = c.stepLiveInfection(dt: dt, speed: speed, acc: &infectionAcc)
        let sprung = c.stepLiveElastic(dt: dt, speed: speed, acc: &elasticAcc)
        return echoed || risen || spread || sprung
    }

    public func stop() { stopped = true }
}

/// The handlers of the echo tools (`echo-tools.ts`).
func paintEchoHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["list_echoes"] = { _ in .object(c.listEchoes()) }
    h["advance_echoes"] = { a in
        let x = try AdvanceEchoesArguments(a)
        return .object(try c.advanceEchoes(seconds: x.seconds))
    }
    h["silence_echoes"] = { a in
        let x = try SilenceEchoesArguments(a)
        return .object(try c.silenceEchoes(strokeId: x.strokeId))
    }
    return h
}

/// Echoes as a stroke result reports them.
func scheduledEchoesJSON(_ list: [PendingEcho]) -> JSONValue { echoesJSON(list) }
