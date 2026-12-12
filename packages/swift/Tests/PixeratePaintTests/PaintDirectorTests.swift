import Foundation
import PixerateConformance
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// A clock whose waits finish at once, calling `onWait` with how many waits there have been.
private final class HookClock: PresenceClock, @unchecked Sendable {
    var time = 0.0
    var waits = 0
    var onWait: ((Int) -> Void)?

    func now() -> Double { time }

    func wait(_ ms: Double) async throws {
        waits += 1
        onWait?(waits)
        try Task.checkCancellation()
        time += max(0, ms)
    }
}

/// Agent playback (#1120): `PaintDirector` paints through the live-stroke path what painting at once paints.
@MainActor
final class PaintDirectorTests: XCTestCase {
    private let wave = (0...12).map { i in PenPoint(x: 20 + Double(i) * 10, y: 60 + 25 * sin(Double(i) / 2), pressure: 0.5 + 0.04 * Double(i)) }
    private let line = (0...8).map { i in PenPoint(x: 30 + Double(i) * 12, y: 100, pressure: 0.7) }

    private func pair() throws -> (PaintEditorController, PaintEditorController, PaintDirector, InstantPresenceClock) {
        let a = try PaintEditorController(width: 160, height: 140)
        let b = try PaintEditorController(width: 160, height: 140)
        let clock = InstantPresenceClock()
        return (a, b, PaintDirector(controller: a, clock: clock, options: PaintDirectorOptions(linger: 0)), clock)
    }

    private func noSnap(_ seed: Int, color: String? = nil) -> PaintStrokeInit {
        var i = PaintStrokeInit(color: color, seed: seed)
        i.snapToPerspective = false
        return i
    }

    func testCommandsPaintWhatPaintingAtOncePaints() async throws {
        let (a, b, director, clock) = try pair()
        let results = await director.perform(.agent, [
            .fill(["color": "#e7dcc0", "opacity": 0.5]),
            .stroke(PaintAgentStroke(noSnap(4, color: "#1d4ed8"), points: wave), note: "A wave"),
            .strokes([PaintAgentStroke(noSnap(5), points: line), PaintAgentStroke(noSnap(6), points: wave.map { PenPoint(x: $0.x, y: $0.y + 30, pressure: $0.pressure) })], label: "Two lines"),
            .fillRegion(["x": 80, "y": 20, "color": "#f59e0b"]),
            .point(x: 150, y: 130, note: "Here"),
            .say("Done"),
        ])
        XCTAssertEqual(results.map(\.error), [nil, nil, nil, nil, nil, nil])
        XCTAssertEqual(results.map(\.command.kind), ["fill", "stroke", "strokes", "fill-region", "point", "say"])
        XCTAssertGreaterThan(clock.elapsed, 1000, "the instant clock still counts the performance's time")

        _ = try b.fillLayer(color: "#e7dcc0", opacity: 0.5)
        _ = try b.paintStroke(noSnap(4, color: "#1d4ed8"), points: wave)
        try b.group("Two lines") {
            _ = try b.paintStroke(noSnap(5), points: line)
            _ = try b.paintStroke(noSnap(6), points: wave.map { PenPoint(x: $0.x, y: $0.y + 30, pressure: $0.pressure) })
        }
        _ = try b.fillRegion(x: 80, y: 20, color: "#f59e0b")
        XCTAssertEqual(a.compositePixels().data, b.compositePixels().data, "identical pixels")
        XCTAssertEqual(a.strokes.map(\.points), b.strokes.map(\.points))
        XCTAssertNil(a.activeStroke)

        guard case .strokes(let batch)? = results[2].value else { return XCTFail("strokes result") }
        XCTAssertEqual(batch.strokeIds, ["s2", "s3"])
        XCTAssertEqual(a.undoLabel, "Fill region")
        _ = a.undo()
        XCTAssertEqual(a.undoLabel, "Two lines", "the batch is one undo step")
        _ = a.undo()
        XCTAssertEqual(a.strokes.count, 1)

        // `point` and `say` only move the cursor; it ends where it pointed, pen up, note cleared.
        let cursor = try XCTUnwrap(director.presence.actor("agent"))
        XCTAssertEqual(cursor.x, 150)
        XCTAssertEqual(cursor.y, 130)
        XCTAssertFalse(cursor.pressed)
        XCTAssertNil(cursor.message)
        XCTAssertEqual(cursor.name, "Agent")
    }

    func testTheCursorFollowsTheStrokeAndNotesShow() async throws {
        let (a, _, director, _) = try pair()
        var seen: [PaintPresenceActor] = []
        director.presence.subscribe { seen += $0 }
        _ = await director.perform(.agent, [.stroke(PaintAgentStroke(noSnap(1), points: wave), note: "Sky")])
        XCTAssertTrue(seen.contains { $0.message == "Sky" })
        let down = seen.filter(\.pressed)
        XCTAssertGreaterThan(down.count, 5, "the pen moves frame by frame while it paints")
        for p in down { XCTAssertTrue(wave.contains { $0.x == p.x && $0.y == p.y }, "pen-down positions are the stroke's points") }
        XCTAssertEqual(down.last.map { [$0.x, $0.y] }, [wave.last!.x, wave.last!.y])
        XCTAssertEqual(a.strokes.count, 1)
    }

    func testFailuresSaySoBeforeAnythingIsPainted() async throws {
        let (a, _, director, _) = try pair()
        let before = a.compositePixels().data
        let results = await director.perform(.agent, [
            .stroke(PaintAgentStroke(PaintStrokeInit(layerId: "nope"), points: wave)),
            .strokes([]),
            .stroke(PaintAgentStroke(points: [])),
        ])
        XCTAssertEqual(results.map(\.ok), [false, false, false])
        XCTAssertEqual(results[1].error, "strokes is empty; give at least one stroke.")
        XCTAssertEqual(results[2].error, "points is empty; give at least one {x, y} in document pixels.")
        XCTAssertEqual(a.compositePixels().data, before)
        XCTAssertNil(a.undoLabel)
    }

    func testCancellingStopsCleanlyKeepingTheStrokesLaid() async throws {
        let c = try PaintEditorController(width: 160, height: 140)
        let clock = HookClock()
        let director = PaintDirector(controller: c, clock: clock, options: PaintDirectorOptions(linger: 0))
        let three = [line, wave, line.map { PenPoint(x: $0.x, y: $0.y - 60, pressure: $0.pressure) }].enumerated().map { PaintAgentStroke(noSnap($0.offset + 1), points: $0.element) }
        // Cancel in the middle of the second stroke: after it began, before it ends.
        var cancelledOpen = false
        var refusal: String?
        clock.onWait = { _ in
            MainActor.assumeIsolated {
                guard c.strokes.count == 1, let open = c.activeStroke, open.points.count > 2, !cancelledOpen else { return }
                // The user can't paint or undo between the batch's strokes.
                XCTAssertNil(c.undo())
                cancelledOpen = true
                director.cancel("call-1")
                XCTAssertNil(c.activeStroke, "the open stroke is dropped at once")
                do { _ = try c.paintStroke(PaintStrokeInit(), points: self.line) } catch { refusal = "\(error)" }
            }
        }
        let results = await director.perform(.agent, [.strokes(three, label: "Three lines"), .say("never")], key: "call-1")
        XCTAssertTrue(cancelledOpen)
        XCTAssertEqual(results.map(\.error), [
            "The mutation was cancelled after 1 of 3 strokes; the 1 painted are one undo step (\"Three lines\").",
            "The mutation was cancelled.",
        ])
        XCTAssertNil(c.activeStroke, "no stroke is left half-open")
        XCTAssertNil(c.busyReason())
        XCTAssertEqual(c.strokes.count, 1)
        XCTAssertEqual(c.undoLabel, "Three lines")
        XCTAssertNil(director.presence.actor("agent"), "the cancelled actor's cursor is gone")
        XCTAssertEqual(refusal, "\"Three lines\" is still being painted (one undo step); wait for it to finish before painting.", "paint from elsewhere waits for the batch")
        _ = c.undo()
        XCTAssertTrue(c.strokes.isEmpty)

        // A new performance with the same key runs again.
        let again = await director.perform(.agent, [.stroke(three[0])], key: "call-1")
        XCTAssertTrue(again[0].ok)
    }

    func testCancellingTheFirstStrokeChangesNothing() async throws {
        let c = try PaintEditorController(width: 120, height: 120)
        let blank = c.compositePixels().data
        let clock = HookClock()
        let director = PaintDirector(controller: c, clock: clock, options: PaintDirectorOptions(linger: 0))
        clock.onWait = { n in MainActor.assumeIsolated { if c.activeStroke?.points.count ?? 0 > 2 { director.cancel("k") } } }
        let results = await director.perform(.agent, [.stroke(PaintAgentStroke(noSnap(1), points: wave))], key: "k")
        XCTAssertEqual(results[0].error, "The mutation was cancelled.")
        XCTAssertNil(c.activeStroke)
        XCTAssertEqual(c.compositePixels().data, blank)
        XCTAssertNil(c.undoLabel)
    }

    func testCancellingTheCallingTaskCancelsThePerformance() async throws {
        let c = try PaintEditorController(width: 120, height: 120)
        let director = PaintDirector(controller: c, clock: RealPresenceClock(), options: PaintDirectorOptions(linger: 0))
        let wave = self.wave, line = self.line
        let task = Task { @MainActor in
            await director.perform(.agent, [.strokes([PaintAgentStroke(self.noSnap(1), points: wave), PaintAgentStroke(self.noSnap(2), points: line)])]).map(\.error)
        }
        try await Task.sleep(for: .milliseconds(150))
        task.cancel()
        let errors = await task.value
        XCTAssertEqual(errors, ["The mutation was cancelled."], "cancelled during the first stroke: nothing kept")
        XCTAssertTrue(c.strokes.isEmpty)
        XCTAssertNil(c.activeStroke)
        XCTAssertNil(c.busyReason())
    }

    func testABigBatchIsSpedUpEvenlyToTheCap() async throws {
        let c = try PaintEditorController(width: 200, height: 200)
        let clock = InstantPresenceClock()
        let director = PaintDirector(controller: c, clock: clock, options: PaintDirectorOptions(linger: 0, maxPerformanceMs: 3000))
        let strokes = (0..<60).map { k in PaintAgentStroke(noSnap(k + 1), points: (0...6).map { PenPoint(x: 10 + Double($0) * 30, y: 3 + Double(k) * 3) }) }
        let results = await director.perform(.agent, [.strokes(strokes)])
        XCTAssertTrue(results[0].ok)
        XCTAssertEqual(c.strokes.count, 60)
        // 60 × (380 ms glide + 250 ms or more) would be well over half a minute.
        XCTAssertLessThanOrEqual(clock.elapsed, 3000 + 1e-6)
        XCTAssertGreaterThan(clock.elapsed, 1000, "a cap, not a skip: the batch still plays")

        director.options.maxPerformanceMs = 0
        let slow = InstantPresenceClock()
        let uncapped = PaintDirector(controller: c, clock: slow, options: PaintDirectorOptions(linger: 0, maxPerformanceMs: 0))
        _ = await uncapped.perform(.agent, [.strokes(Array(strokes.prefix(10)))])
        XCTAssertGreaterThan(slow.elapsed, 10 * 380)
    }

    func testTimesPaceTheStrokeAndSpeedScalesIt() {
        let timed = [PenPoint(x: 0, y: 0, t: 100), PenPoint(x: 100, y: 0, t: 150), PenPoint(x: 200, y: 0, t: 500)]
        XCTAssertEqual(strokeSchedule(timed), [0, 0.125, 1])
        XCTAssertEqual(strokeDuration(timed), 400)
        XCTAssertEqual(strokeSchedule([PenPoint(x: 0, y: 0), PenPoint(x: 30, y: 0), PenPoint(x: 120, y: 0)]), [0, 0.25, 1])
        XCTAssertEqual(strokeDuration([PenPoint(x: 0, y: 0), PenPoint(x: 30, y: 0)]), 250, "at least 250 ms")
        XCTAssertEqual(strokeDuration([PenPoint(x: 0, y: 0), PenPoint(x: 9000, y: 0)], max: 1800), 1800)
        let sweep = sweepPath(RasterRect(x: 0, y: 0, width: 100, height: 50), rows: 2)
        XCTAssertEqual(sweep.map(\.x), [4, 96, 96, 4])
        XCTAssertEqual(sweep.map(\.y), [14.5, 14.5, 35.5, 35.5])
    }

    /// The `director-playback` scenario with and without a director: the same pixels after every step.
    func testTheDirectorScenarioPaintsWhatTheToolsPaintAtOnce() async throws {
        let scenario = try XCTUnwrap(try ConformanceScenario.load(domain: "paint").first { $0.id == "director-playback" })
        XCTAssertEqual(scenario.setup["director"], .bool(true))
        var direct = scenario.setup
        direct["director"] = nil
        let played = try PaintConformanceHost(setup: scenario.setup)
        let atOnce = try PaintConformanceHost(setup: direct)
        XCTAssertNotNil(played.director)
        XCTAssertNil(atOnce.director)
        for step in scenario.steps {
            let a = await played.callTool(step.tool, step.arguments)
            let b = await atOnce.callTool(step.tool, step.arguments)
            XCTAssertEqual(a.isError, b.isError, step.tool)
            if a.isError { XCTAssertEqual(a.text, b.text, step.tool) }
            // Layer ids are generated (they differ between the two editors); the scenario's recording checks them.
            for key in ["bounds", "dabs", "strokeIds", "strokeId", "pixelCount"] {
                XCTAssertEqual(a.structuredContent?[key], b.structuredContent?[key], "\(step.tool) \(key)")
            }
            XCTAssertEqual(try played.pixels(paper: true).data, try atOnce.pixels(paper: true).data, "\(step.tool): identical pixels")
        }
        XCTAssertEqual(played.controller.undoLabel, atOnce.controller.undoLabel)
    }
}
