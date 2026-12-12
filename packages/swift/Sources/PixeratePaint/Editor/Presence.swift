import Foundation
import Observation
import PixerateCore
import PixerateRaster

// Agent "performances" on the paint canvas (#1120), a port of `paint-editor/presence.ts` with the
// shared parts of `tools/presence.ts` (the cursor store, the cursor tween and the per-actor queue):
// a director acts each command out with the agent's cursor in document pixels, so a stroke is
// painted live along its path (the canvas updates as the dabs land) and commits as one undo step, a
// fill is rubbed across the sheet first, and a replay starts from the strokes it copies. The clock
// is injectable (`PresenceClock`, as `AgentTextDirector` takes it), so performances are repeatable
// in tests and recordings.

/// The cursor colours actors take in turn when they don't bring one (`PRESENCE_COLORS`).
public let paintPresenceColors = ["#7c3aed", "#db2777", "#0891b2", "#ea580c", "#16a34a"]

/// An agent's cursor on the canvas (`PresenceActor`).
public struct PaintPresenceActor: Equatable, Sendable, Identifiable {
    public var id: String
    /// The name on its tag (default the id).
    public var name: String
    /// CSS colour (`#rrggbb`).
    public var color: String
    /// Pen position in document pixels.
    public var x: Double
    public var y: Double
    /// The pen is down (painting, rubbing a fill, pointing).
    public var pressed: Bool
    /// A short note shown next to the cursor (what the agent is doing, or what it `say`s).
    public var message: String?

    public init(id: String, name: String? = nil, color: String = paintPresenceColors[0], x: Double = 0, y: Double = 0, pressed: Bool = false, message: String? = nil) {
        self.id = id
        self.name = name ?? id
        self.color = color
        self.x = x
        self.y = y
        self.pressed = pressed
        self.message = message
    }
}

/// Who an agent is, for its cursor (`PresenceActorInfo`).
public struct PaintPresenceActorInfo: Equatable, Sendable {
    public var id: String
    public var name: String?
    public var color: String?

    public init(id: String, name: String? = nil, color: String? = nil) {
        self.id = id
        self.name = name
        self.color = color
    }

    /// The agent tools act as when the caller doesn't say who it is.
    public static let agent = PaintPresenceActorInfo(id: "agent", name: "Agent")
}

/**
 * Cursor positions (document pixels), pen state and notes of the agents painting, for an overlay
 * (`PaintPresence`). Observable: a SwiftUI view that reads `actors` redraws as they move. Hosts that
 * don't use Observation can `subscribe`.
 */
@MainActor
@Observable
public final class PaintPresence {
    public private(set) var actors: [PaintPresenceActor] = []
    @ObservationIgnored private var listeners: [UUID: ([PaintPresenceActor]) -> Void] = [:]

    nonisolated public init() {}

    /// The actor with `id`, if it is on the canvas.
    public func actor(_ id: String) -> PaintPresenceActor? { actors.first { $0.id == id } }

    /// Adds or changes an actor: `change` gets its current state (a new one starts at (0, 0), pen up,
    /// named by its id, in the next colour). With `create: false` an actor that isn't there stays away.
    public func update(_ id: String, create: Bool = true, _ change: (inout PaintPresenceActor) -> Void) {
        if let index = actors.firstIndex(where: { $0.id == id }) {
            var a = actors[index]
            change(&a)
            guard a != actors[index] else { return }
            actors[index] = a
        } else {
            guard create else { return }
            var a = PaintPresenceActor(id: id, color: paintPresenceColors[actors.count % paintPresenceColors.count])
            change(&a)
            actors.append(a)
        }
        notify()
    }

    /// Moves an actor's pen (document pixels).
    public func move(_ id: String, x: Double, y: Double) {
        update(id) {
            $0.x = x
            $0.y = y
        }
    }

    public func remove(_ id: String) {
        guard actors.contains(where: { $0.id == id }) else { return }
        actors.removeAll { $0.id == id }
        notify()
    }

    /// Calls `listener` with the actors after every change. Keep the token; `unsubscribe` with it.
    @discardableResult
    public func subscribe(_ listener: @escaping ([PaintPresenceActor]) -> Void) -> UUID {
        let token = UUID()
        listeners[token] = listener
        return token
    }

    public func unsubscribe(_ token: UUID) { listeners[token] = nil }

    private func notify() {
        let actors = self.actors
        for listener in listeners.values { listener(actors) }
    }
}

// MARK: - Commands

/// One stroke for a director to paint: what it paints with and its points (document pixels).
public struct PaintAgentStroke {
    public var stroke: PaintStrokeInit
    public var points: [PenPoint]

    public init(_ stroke: PaintStrokeInit = PaintStrokeInit(), points: [PenPoint]) {
        self.stroke = stroke
        self.points = points
    }
}

/// What an agent asks for (`PaintAgentCommand`). Each command that paints commits as one undo step.
public enum PaintAgentCommand {
    /// Paints one stroke live along its points.
    case stroke(PaintAgentStroke, note: String? = nil)
    /// Paints several strokes live in turn, as one undo step named `label` (default "<brush> path stroke").
    case strokes([PaintAgentStroke], label: String? = nil, note: String? = nil)
    /// Rubs across the sheet, then fills the layer: the arguments `fill_layer` takes.
    case fill(JSONObject, note: String? = nil)
    /// Taps each seed point, then fills the region: the arguments `fill_region` takes.
    case fillRegion(JSONObject, note: String? = nil)
    /// Glides to the first stroke it copies, replays them, then glides to what it painted.
    case replay(ReplayOptions, note: String? = nil)
    /// Glides to a point (document pixels) and taps it.
    case point(x: Double, y: Double, note: String? = nil)
    /// Shows a note by the cursor.
    case say(String)

    /// The command's kind, as `PaintAgentCommand.kind` in TS (`stroke`, `strokes`, `fill`, `fill-region`, `replay`, `point`, `say`).
    public var kind: String {
        switch self {
        case .stroke: return "stroke"
        case .strokes: return "strokes"
        case .fill: return "fill"
        case .fillRegion: return "fill-region"
        case .replay: return "replay"
        case .point: return "point"
        case .say: return "say"
        }
    }
}

/// Several strokes painted as one undo step (`PaintStrokesResult`).
public struct PaintStrokesResult {
    public var layerId: String
    public var bounds: RasterRect?
    public var dabs: Int
    public var strokeIds: [String]
    /// The last stroke's result (its brush load, wet paint and vortex summary).
    public var last: PaintStrokeResult?

    /// As the `stroke_path` tool returns it through a director.
    public var json: JSONObject {
        var o: JSONObject = ["layerId": .string(layerId), "bounds": rectJSON(bounds), "dabs": .number(Double(dabs)), "strokeIds": .array(strokeIds.map { .string($0) })]
        if let load = last?.mixerLoad { o["mixerLoad"] = loadResult(load) }
        if let wet = last?.wet { o["wet"] = .bool(wet) }
        if let vortex = last?.vortex { o["vortex"] = vortex.json }
        return o
    }
}

/// What a command painted or changed.
public enum PaintPerformanceValue {
    case none
    case stroke(PaintStrokeResult)
    case strokes(PaintStrokesResult)
    /// A fill's or replay's result, as its tool returns it.
    case object(JSONObject)
}

/// How one command went (`PaintPerformanceResult`): its value, or the sentence it failed with.
public struct PaintPerformanceResult {
    public var command: PaintAgentCommand
    public var value: PaintPerformanceValue?
    public var error: String?
    public var ok: Bool { error == nil }
}

public struct PaintDirectorOptions: Sendable {
    /// 1 = natural speed; 2 = twice as fast.
    public var speed: Double
    /// Hide each actor's cursor this long after its last command (ms; 0 keeps it).
    public var linger: Double
    /// Longest a stroke takes to paint at speed 1 (ms); longer strokes are sped up.
    public var maxStrokeMs: Double
    /**
     * Longest one painting command (`stroke`, `strokes`) takes, glides included (ms, after `speed`;
     * 0 for no cap). A batch that would take longer has every glide and stroke sped up evenly, so
     * 500 strokes take seconds rather than minutes.
     */
    public var maxPerformanceMs: Double

    public init(speed: Double = 1, linger: Double = 1500, maxStrokeMs: Double = 1800, maxPerformanceMs: Double = 4000) {
        self.speed = speed
        self.linger = linger
        self.maxStrokeMs = maxStrokeMs
        self.maxPerformanceMs = maxPerformanceMs
    }
}

/// About a frame at 60 frames a second (ms).
private let FRAME = 16.0
/// How long the cursor glides to a stroke's start at speed 1 (ms).
private let GLIDE = 380.0
private let CANCELLED = "The mutation was cancelled."

/// Where along a stroke each point is reached, 0...1: by its time `t` when the points have times, else by distance (`strokeSchedule`).
public func strokeSchedule(_ points: [PenPoint]) -> [Double] {
    if points.count < 2 { return points.map { _ in 1 } }
    if let t0 = points[0].t, let t1 = points[points.count - 1].t, points.allSatisfy({ $0.t?.isFinite == true }), t1 > t0 {
        return points.map { Swift.min(1, Swift.max(0, ($0.t! - t0) / (t1 - t0))) }
    }
    var acc = [0.0]
    for i in 1..<points.count { acc.append(acc[i - 1] + hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)) }
    let total = acc[acc.count - 1]
    return total > 0 ? acc.map { $0 / total } : points.map { _ in 1 }
}

/// How long a stroke takes to paint at speed 1 (ms): its recorded duration, else ~1.5 px/ms, between 250 ms and `max` (`strokeDuration`).
public func strokeDuration(_ points: [PenPoint], max: Double = 1800) -> Double {
    var ms: Double
    if let t0 = points.first?.t, let t1 = points.last?.t, points.allSatisfy({ $0.t?.isFinite == true }), t1 > t0 {
        ms = t1 - t0
    } else {
        var length = 0.0
        if points.count > 1 { for i in 1..<points.count { length += hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y) } }
        ms = length / 1.5
    }
    return Swift.min(max, Swift.max(250, ms))
}

/// A zig-zag across `rect` (for a fill rubbed over the sheet), `rows` passes from the top (`sweepPath`).
public func sweepPath(_ rect: RasterRect, rows: Int = 4) -> [Point2] {
    let x = Double(rect.x), y0 = Double(rect.y), w = Double(rect.width), h = Double(rect.height)
    let inset = Swift.min(w, h) * 0.08
    let left = x + inset, right = x + w - inset
    var out: [Point2] = []
    for r in 0..<rows {
        let y = y0 + inset + (h - 2 * inset) * (Double(r) + 0.5) / Double(rows)
        if r % 2 == 1 {
            out.append(Point2(x: right, y: y))
            out.append(Point2(x: left, y: y))
        } else {
            out.append(Point2(x: left, y: y))
            out.append(Point2(x: right, y: y))
        }
    }
    return out
}

/// A cancelled performance (`cancel(key:)` or a cancelled task).
struct PaintPerformanceCancelled: Error {}

// MARK: - Director

/**
 * Acts out agent commands on a paint canvas (`PaintDirector`): the actor's cursor glides to the
 * stroke's start and paints it live through the controller's live-stroke path (`beginStroke`, its
 * points pushed frame by frame as the cursor reaches them, paced by their times or evenly, then
 * `end`), so the result is the stroke painted at once, as one undo step; fills are rubbed across
 * the sheet first; replays start from the strokes they copy. Commands queue per actor (different
 * actors run side by side). A command that cannot apply (an unknown or locked layer, a stroke the
 * user is still painting) fails with the controller's sentence before anything is painted.
 *
 * It runs on the main actor, a frame at a time: between frames it waits on its clock, so input
 * keeps flowing. With `InstantPresenceClock` a performance runs without waiting (tests, recordings).
 */
@MainActor
public final class PaintDirector {
    /// The controller it paints on (on the main actor; the controller is not thread-safe).
    nonisolated(unsafe) public let controller: PaintEditorController
    /// The agents' cursors, for the host's overlay.
    public let presence: PaintPresence
    public var options: PaintDirectorOptions
    nonisolated(unsafe) public let clock: PresenceClock

    /// The last performance queued for each actor: performances run one after another per actor.
    private var tails: [String: Task<Void, Never>] = [:]
    private var cancelled: Set<String> = []
    private var currentRun: (actorId: String, key: String)?
    /// The stroke the current keyed run has open, so `cancel` can drop it at once.
    private var openStroke: (key: String, stroke: PaintLiveStroke)?
    private var calls = 0
    private var finished: [Int: [PaintPerformanceResult]] = [:]

    /// Made anywhere (a test's or a host's setup); it then runs on the main actor.
    nonisolated public init(controller: PaintEditorController, presence: PaintPresence = PaintPresence(), clock: PresenceClock = RealPresenceClock(), options: PaintDirectorOptions = PaintDirectorOptions()) {
        self.controller = controller
        self.presence = presence
        self.clock = clock
        self.options = options
    }

    /// Cancels any queued or running performance with `key`: the stroke it is painting is dropped
    /// (nothing half-open is left), strokes it already laid stay, and its remaining commands fail.
    public func cancel(_ key: String) {
        cancelled.insert(key)
        if let run = currentRun, run.key == key {
            currentRun = nil
            if let open = openStroke, open.key == key {
                openStroke = nil
                if controller.activeStroke === open.stroke { open.stroke.cancel() }
            }
            presence.remove(run.actorId)
        }
    }

    /// Acts out `commands` in order for `actor`, returning one result per command. Cancelling the
    /// calling task cancels the performance as `cancel(key:)` does.
    @discardableResult
    public func perform(_ actor: PaintPresenceActorInfo, _ commands: [PaintAgentCommand], key: String? = nil) async -> [PaintPerformanceResult] {
        if let key { cancelled.remove(key) }
        let previous = tails[actor.id]
        calls += 1
        let call = calls
        let count = commands.count
        // Results stay on the main actor (commands aren't Sendable): the task leaves them in `finished`.
        let work = Task { @MainActor [weak self] in
            await previous?.value
            guard let self else { return }
            self.finished[call] = await self.run(actor, commands, key: key)
        }
        let tail = Task { @MainActor in await work.value }
        tails[actor.id] = tail
        await withTaskCancellationHandler {
            await work.value
        } onCancel: {
            work.cancel()
        }
        let results = finished.removeValue(forKey: call) ?? []
        if results.count != count { return [] }
        scheduleLinger(for: actor.id, after: tail)
        return results
    }

    private func isCancelled(_ key: String?) -> Bool {
        Task.isCancelled || (key.map { cancelled.contains($0) } ?? false)
    }

    private func run(_ actor: PaintPresenceActorInfo, _ commands: [PaintAgentCommand], key: String?) async -> [PaintPerformanceResult] {
        if isCancelled(key) { return commands.map { PaintPerformanceResult(command: $0, error: CANCELLED) } }
        presence.update(actor.id) {
            if let name = actor.name { $0.name = name }
            if let color = actor.color { $0.color = color }
        }
        if let key { currentRun = (actor.id, key) }
        defer {
            if let key, currentRun?.key == key { currentRun = nil }
            presence.update(actor.id, create: false) {
                $0.message = nil
                $0.pressed = false
            }
        }
        var results: [PaintPerformanceResult] = []
        for command in commands {
            if isCancelled(key) {
                results.append(PaintPerformanceResult(command: command, error: CANCELLED))
                continue
            }
            do {
                results.append(PaintPerformanceResult(command: command, value: try await performOne(actor.id, command, key: key)))
            } catch is PaintPerformanceCancelled {
                results.append(PaintPerformanceResult(command: command, error: CANCELLED))
            } catch is CancellationError {
                results.append(PaintPerformanceResult(command: command, error: CANCELLED))
            } catch {
                results.append(PaintPerformanceResult(command: command, error: (error as? LocalizedError)?.errorDescription ?? "\(error)"))
            }
        }
        return results
    }

    /// Hides an actor's cursor `linger` ms after its last performance, unless another followed.
    private func scheduleLinger(for id: String, after tail: Task<Void, Never>) {
        let delay = options.linger
        guard delay > 0 else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            try? await self.clock.wait(delay)
            guard self.tails[id] == tail else { return }
            self.presence.remove(id)
            self.tails[id] = nil
        }
    }

    // MARK: Moves

    private func ms(_ n: Double) -> Double { (n / Swift.max(0.1, options.speed)).rounded() }

    private func wait(_ ms: Double, _ key: String?) async throws {
        do { try await clock.wait(ms) } catch is CancellationError { throw PaintPerformanceCancelled() }
        if isCancelled(key) { throw PaintPerformanceCancelled() }
    }

    /// Glides the cursor from where it is to `to` over `duration` ms (ease-out cubic, ~60 frames a
    /// second; `tweenPresenceCursor`). An actor that just appeared starts there instead of the corner.
    private func glide(_ id: String, to: Point2, duration: Double, key: String?) async throws {
        guard let a = presence.actor(id), a.x != 0 || a.y != 0 else {
            presence.move(id, x: to.x, y: to.y)
            return
        }
        try await tween(id, from: Point2(x: a.x, y: a.y), to: to, duration: duration, key: key)
    }

    private func tween(_ id: String, from: Point2, to: Point2, duration: Double, key: String?) async throws {
        let frames = Swift.max(1, Int((duration / FRAME).rounded()))
        for f in 1...frames {
            let t = Double(f) / Double(frames)
            let e = 1 - pow(1 - t, 3)
            presence.move(id, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e)
            try await wait(duration / Double(frames), key)
        }
    }

    private func say(_ id: String, _ text: String?, _ duration: Double, key: String?) async throws {
        guard let text, !text.isEmpty else { return }
        presence.update(id) { $0.message = text }
        try await wait(ms(duration), key)
    }

    private func tap(_ id: String, _ duration: Double, key: String?) async throws {
        presence.update(id) { $0.pressed = true }
        defer { presence.update(id, create: false) { $0.pressed = false } }
        try await wait(ms(duration), key)
    }

    private func performOne(_ id: String, _ command: PaintAgentCommand, key: String?) async throws -> PaintPerformanceValue {
        let c = controller
        switch command {
        case .say(let text):
            try await say(id, text, 900, key: key)
            return .none
        case .point(let x, let y, let note):
            try await say(id, note, 500, key: key)
            try await glide(id, to: Point2(x: x, y: y), duration: ms(GLIDE), key: key)
            try await tap(id, 110, key: key)
            return .none
        case .stroke(let stroke, let note):
            try await say(id, note, 500, key: key)
            let points = try c.checkPoints(stroke.points)
            let pace = pacing([points])
            return .stroke(try await paintLive(id, stroke.stroke, points, glideMs: pace.glide, strokeMs: pace.strokes[0], group: nil, key: key))
        case .strokes(let strokes, let label, let note):
            try await say(id, note, 500, key: key)
            return .strokes(try await paintStrokes(id, strokes, label: label, key: key))
        case .fill(let args, let note):
            try await say(id, note, 500, key: key)
            let canvas = c.doc.canvas
            let path = sweepPath(RasterRect(x: 0, y: 0, width: canvas.width, height: canvas.height))
            try await glide(id, to: path[0], duration: ms(GLIDE), key: key)
            presence.update(id) { $0.pressed = true }
            do {
                for i in 1..<path.count { try await tween(id, from: path[i - 1], to: path[i], duration: ms(i % 2 == 1 ? 260 : 90), key: key) }
            } catch {
                presence.update(id, create: false) { $0.pressed = false }
                throw error
            }
            presence.update(id) { $0.pressed = false }
            return .object(try paintFillLayer(c, args))
        case .fillRegion(let args, let note):
            try await say(id, note, 500, key: key)
            var seeds: [Point2] = []
            if let points = args["points"]?.arrayValue, !points.isEmpty {
                seeds = points.compactMap { v in v.objectValue.flatMap { o in o["x"]?.numberValue.flatMap { x in o["y"]?.numberValue.map { Point2(x: x, y: $0) } } } }
            } else if let x = args["x"]?.numberValue, let y = args["y"]?.numberValue {
                seeds = [Point2(x: x, y: y)]
            }
            for p in seeds {
                try await glide(id, to: p, duration: ms(240), key: key)
                try await tap(id, 90, key: key)
            }
            return .object(try paintFillRegion(c, args))
        case .replay(let replay, let note):
            try await say(id, note, 500, key: key)
            if let first = c.strokes.first(where: { replay.strokeIds.contains($0.id) })?.points.first {
                try await glide(id, to: Point2(x: first.x, y: first.y), duration: ms(GLIDE), key: key)
            }
            let result = try c.replayStrokes(replay)
            if let b = result["bounds"]?.objectValue, let x = b["x"]?.numberValue, let y = b["y"]?.numberValue, let w = b["width"]?.numberValue, let h = b["height"]?.numberValue {
                try await glide(id, to: Point2(x: x + w / 2, y: y + h / 2), duration: ms(520), key: key)
            }
            return .object(result)
        }
    }

    // MARK: Strokes

    /// How long the glide before each stroke and each stroke take (ms): natural pace after `speed`,
    /// sped up evenly when the whole would take longer than `maxPerformanceMs`.
    private func pacing(_ strokes: [[PenPoint]]) -> (glide: Double, strokes: [Double]) {
        let glide = ms(GLIDE)
        var durations = strokes.map { ms(strokeDuration($0, max: options.maxStrokeMs)) }
        let total = durations.reduce(0, +) + glide * Double(strokes.count)
        let cap = options.maxPerformanceMs
        guard cap > 0, total > cap else { return (glide, durations) }
        let factor = cap / total
        durations = durations.map { $0 * factor }
        return (glide * factor, durations)
    }

    /**
     * Paints a stroke live: begins it (validating the layer and brush before the cursor moves),
     * glides to its start, pushes its points frame by frame as the cursor reaches them, then ends it.
     * Any failure or cancellation drops the open stroke, so nothing is left half-open.
     */
    private func paintLive(_ id: String, _ initIn: PaintStrokeInit, _ points: [PenPoint], glideMs: Double, strokeMs: Double, group: PaintLiveGroup?, key: String?) async throws -> PaintStrokeResult {
        let c = controller
        var i = initIn
        if i.start == nil { i.start = Point2(x: points[0].x, y: points[0].y) }
        let begin = { try c.beginStroke(i) }
        let session = try group.map { try $0.within(begin) } ?? begin()
        if let key { openStroke = (key, session) }
        defer { if let key, openStroke?.key == key { openStroke = nil } }
        do {
            try await glide(id, to: Point2(x: points[0].x, y: points[0].y), duration: glideMs, key: key)
            presence.update(id) { $0.pressed = true }
            let at = strokeSchedule(points)
            let frames = Swift.max(1, Int((strokeMs / FRAME).rounded()))
            var next = 0
            for f in 1...frames {
                if isCancelled(key) { throw PaintPerformanceCancelled() }
                let t = Double(f) / Double(frames)
                let from = next
                while next < points.count && at[next] <= t + 1e-9 { next += 1 }
                if next > from {
                    session.push(Array(points[from..<next]))
                    presence.move(id, x: points[next - 1].x, y: points[next - 1].y)
                }
                if f < frames { try await wait(strokeMs / Double(frames), key) }
            }
            if isCancelled(key) { throw PaintPerformanceCancelled() }
            if next < points.count { session.push(Array(points[next...])) }
            // A path-mapped effect paints along the whole path once it is known.
            if session.needsPathRender { try await session.renderPath() }
            if isCancelled(key) { throw PaintPerformanceCancelled() }
            presence.update(id) { $0.pressed = false }
            let result = try session.end()
            // Inside a live group the commit joins the group's step without telling listeners: show it.
            if group != nil { c.emit(result.bounds.map { [$0] }) }
            return result
        } catch {
            if c.activeStroke === session { session.cancel() }
            presence.update(id, create: false) { $0.pressed = false }
            throw error
        }
    }

    /**
     * Paints several strokes live in turn as one undo step (`strokes`). The user can't paint or undo
     * between them. A failure puts everything back; a cancellation keeps the strokes laid so far (as
     * the one step) and fails with how many there are.
     */
    private func paintStrokes(_ id: String, _ strokes: [PaintAgentStroke], label: String?, key: String?) async throws -> PaintStrokesResult {
        let c = controller
        if strokes.isEmpty { throw PaintEditorError("strokes is empty; give at least one stroke.") }
        let checked = try strokes.map { PaintAgentStroke($0.stroke, points: try c.checkPoints($0.points)) }
        let first = checked[0].stroke
        let base = first.brushId.flatMap { c.getBrush($0) } ?? c.brush
        let stepLabel = label ?? "\(base.name) path stroke"
        let pace = pacing(checked.map(\.points))
        var stopped = false
        let result = try await c.groupLive(stepLabel) { group -> PaintStrokesResult in
            var out = PaintStrokesResult(layerId: first.layerId ?? c.doc.activeLayerId ?? "", bounds: nil, dabs: 0, strokeIds: [])
            for (k, s) in checked.enumerated() {
                do {
                    if isCancelled(key) { throw PaintPerformanceCancelled() }
                    let r = try await paintLive(id, s.stroke, s.points, glideMs: pace.glide, strokeMs: pace.strokes[k], group: group, key: key)
                    out.layerId = r.layerId
                    out.bounds = unionRectOpt(out.bounds, r.bounds)
                    out.dabs += r.dabs
                    if let sid = r.strokeId { out.strokeIds.append(sid) }
                    out.last = r
                } catch is PaintPerformanceCancelled where k > 0 {
                    stopped = true
                    return out
                } catch is CancellationError where k > 0 {
                    stopped = true
                    return out
                }
            }
            return out
        }
        if stopped {
            let n = result.strokeIds.count
            throw PaintEditorError("The mutation was cancelled after \(n) of \(checked.count) strokes; the \(n) painted are one undo step (\"\(stepLabel)\").")
        }
        return result
    }
}

// MARK: - Fills from tool arguments

/// `fill_layer` from its arguments.
func paintFillLayer(_ c: PaintEditorController, _ a: JSONObject) throws -> JSONObject {
    try c.fillLayer(layerId: a["layerId"]?.stringValue, color: a["color"]?.stringValue, opacity: a["opacity"]?.numberValue, grain: a["grain"]?.numberValue, pressure: a["pressure"]?.numberValue, blend: a["blend"]?.stringValue)
}

/// `fill_region` from its arguments.
func paintFillRegion(_ c: PaintEditorController, _ a: JSONObject) throws -> JSONObject {
    let pts: [FillRegionPoint]? = a["points"]?.arrayValue.map { arr in
        arr.compactMap { v -> FillRegionPoint? in
            guard let o = v.objectValue, let x = o["x"]?.numberValue, let y = o["y"]?.numberValue else { return nil }
            return FillRegionPoint(x: x, y: y)
        }
    }
    return try c.fillRegion(
        x: a["x"]?.numberValue, y: a["y"]?.numberValue, points: pts, layerId: a["layerId"]?.stringValue,
        reference: a["reference"]?.stringValue, color: a["color"]?.stringValue, opacity: a["opacity"]?.numberValue,
        blend: a["blend"]?.stringValue, blendMode: a["blendMode"]?.stringValue, tolerance: a["tolerance"]?.numberValue,
        closeGap: a["closeGap"]?.numberValue, expand: a["expand"]?.numberValue, antialias: a["antialias"]?.boolValue,
        grain: a["grain"]?.numberValue, pressure: a["pressure"]?.numberValue, wet: a["wet"]?.boolValue
    )
}
