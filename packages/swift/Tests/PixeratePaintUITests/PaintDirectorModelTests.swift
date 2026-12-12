import Foundation
import PixerateCore
import PixeratePaint
import XCTest
@testable import PixeratePaintUI

/// Agent playback through the model's registry (#1120): with a director, directed tools are painted
/// live by the calling agent's cursor and return when the performance ends.
@MainActor
final class PaintDirectorModelTests: XCTestCase {
    private func model(director: Bool) throws -> PaintEditorModel {
        let c = try PaintEditorController(width: 200, height: 160)
        return try PaintEditorModel(controller: c, director: director ? PaintDirector(controller: c, clock: InstantPresenceClock(), options: PaintDirectorOptions(linger: 0)) : nil)
    }

    func testTheCursorPaintsAStrokePathCallLive() async throws {
        let model = try model(director: true)
        let presence = try XCTUnwrap(model.presence)
        var trail: [PaintPresenceActor] = []
        var shownWhilePainting = 0
        presence.subscribe { actors in trail += actors }
        let sub = model.controller.subscribe { if model.controller.activeStroke != nil { shownWhilePainting += 1 } }
        defer { sub.cancel() }

        let r = await model.registry.callTool("stroke_path", ["path": "M 20 40 L 180 40 M 20 120 L 180 120", "color": "#16a34a", "seed": 2], actor: ToolActor(id: "claude", name: "Claude"))
        XCTAssertFalse(r.isError, r.text ?? "")
        XCTAssertEqual(r.structuredContent?["strokeIds"], ["s1", "s2"])
        XCTAssertNil(model.controller.activeStroke, "the call returns once the performance has ended")
        XCTAssertEqual(model.undoLabel, "6B pencil path stroke", "the whole path is one undo step")
        XCTAssertGreaterThan(shownWhilePainting, 4, "the canvas hears each frame of paint")

        // The calling agent's cursor travelled along both subpaths, pen down while painting.
        XCTAssertTrue(trail.allSatisfy { $0.id == "claude" && $0.name == "Claude" })
        let down = trail.filter(\.pressed)
        XCTAssertGreaterThan(down.count, 8)
        XCTAssertTrue(down.allSatisfy { ($0.y == 40 || $0.y == 120) && $0.x >= 20 && $0.x <= 180 }, "pen-down positions are on the path")
        let first = try XCTUnwrap(down.firstIndex { $0.y == 120 })
        XCTAssertTrue(down[..<first].allSatisfy { $0.y == 40 }, "the subpaths are painted in turn")
        let xs: [Double] = down[..<first].map(\.x)
        XCTAssertEqual(xs, xs.sorted(), "left to right along the first")
        XCTAssertTrue(trail.contains { !$0.pressed && $0.y > 40 && $0.y < 120 }, "it glides, pen up, between subpaths")
        XCTAssertEqual(presence.actor("claude")?.pressed, false)
    }

    func testTheCursorPaintsAPaintStrokesCallStrokeByStroke() async throws {
        let model = try model(director: true)
        var trail: [PaintPresenceActor] = []
        model.presence!.subscribe { actors in trail += actors }
        let r = await model.registry.callTool("paint_strokes", ["strokes": [
            ["points": [["x": 20, "y": 30], ["x": 100, "y": 30], ["x": 180, "y": 30]], "color": "#dc2626", "seed": 1],
            ["points": [["x": 20, "y": 90], ["x": 100, "y": 90], ["x": 180, "y": 90]], "seed": 2],
        ]])
        XCTAssertFalse(r.isError, r.text ?? "")
        XCTAssertEqual(r.structuredContent?["strokeIds"], ["s1", "s2"])
        XCTAssertEqual(model.undoLabel, "6B pencil strokes", "the batch is one undo step")
        let down = trail.filter(\.pressed)
        let onStrokes = down.filter { (a: PaintPresenceActor) -> Bool in a.y == 30 || a.y == 90 }
        XCTAssertEqual(onStrokes.count, down.count, "pen-down positions are the strokes' points")
        let firstOfSecond = try XCTUnwrap(down.firstIndex { $0.y == 90 })
        XCTAssertTrue(down[firstOfSecond...].allSatisfy { $0.y == 90 }, "one stroke after the other")
        XCTAssertEqual(down.last.map { [$0.x, $0.y] }, [180, 90])
        let bad = await model.registry.callTool("paint_strokes", ["strokes": [["points": [["x": 1, "y": 1]]], ["points": [["x": 1, "y": 1, "pressure": 2]]]]])
        XCTAssertTrue(bad.isError)
        XCTAssertEqual(model.controller.strokes.count, 2, "a bad stroke is refused before any is painted")
    }

    func testFillsAndReplaysPlayAndOtherToolsRunAsBefore() async throws {
        let model = try model(director: true)
        var rubbed = false
        model.presence!.subscribe { actors in if actors.contains(where: \.pressed) { rubbed = true } }
        let fill = await model.registry.callTool("fill_layer", ["color": "#fde68a"])
        XCTAssertFalse(fill.isError)
        XCTAssertTrue(rubbed, "the fill is rubbed across the sheet")
        let stroke = await model.registry.callTool("paint_stroke", ["points": [["x": 10, "y": 10], ["x": 90, "y": 50]], "seed": 1])
        XCTAssertEqual(stroke.structuredContent?["strokeId"], "s1")
        let replay = await model.registry.callTool("replay_strokes", ["strokeIds": ["s1"], "dx": 40])
        XCTAssertEqual(replay.structuredContent?["strokeIds"], ["s2"])
        XCTAssertEqual(model.presence!.actor("agent")?.name, "Agent", "without a caller, the cursor is the default agent")
        let bad = await model.registry.callTool("paint_stroke", ["layerId": "nope", "points": [["x": 1, "y": 1]]])
        XCTAssertTrue(bad.isError)
        XCTAssertEqual(bad.text, "Unknown layer \"nope\". Call list_layers for the ids.")
        let color = await model.registry.callTool("set_color", ["color": "#123456"])
        XCTAssertFalse(color.isError)
    }

    func testWithoutADirectorCallsApplyAtOnce() async throws {
        let model = try model(director: false)
        XCTAssertNil(model.presence)
        let r = await model.registry.callTool("stroke_path", ["path": "M 20 40 L 180 40", "seed": 2])
        XCTAssertFalse(r.isError)
        XCTAssertEqual(model.controller.strokes.count, 1)
    }

    func testADirectorOverAnotherControllerIsRefused() throws {
        let other = try PaintEditorController(width: 10, height: 10)
        XCTAssertThrowsError(try PaintEditorModel(controller: PaintEditorController(width: 10, height: 10), director: PaintDirector(controller: other))) {
            XCTAssertEqual("\($0)", "The director paints on another controller; make it with this model's controller.")
        }
    }
}
