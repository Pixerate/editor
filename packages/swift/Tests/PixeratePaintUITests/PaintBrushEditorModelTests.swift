import PixerateCore
import PixeratePaint
import XCTest
@testable import PixeratePaintUI

/// The brush editor (`PaintBrushEditor`): sections for the active brush, edits through `setBrushSpec`, Save as.
@MainActor
final class PaintBrushEditorModelTests: XCTestCase {
    private func control(_ model: PaintEditorModel, _ path: String) -> BrushEditorControl? {
        model.brushEditorSectionList.flatMap(\.controls).first { $0.path == path }
    }

    func testSectionsFollowTheActiveBrush() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        XCTAssertEqual(model.brushEditorSectionList.first?.id, "medium")
        XCTAssertNotNil(control(model, "tip.size"))
        XCTAssertEqual(control(model, "glitter")?.value, .bool(false))
        XCTAssertNil(model.brushEditorScopeNote)
        model.selectBrush("velvet")
        XCTAssertEqual(control(model, "flock")?.value, .bool(true))
        XCTAssertNotNil(control(model, "flock.sheen"))
    }

    func testEditsApplyToTheBrushWithoutAnUndoStep() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let undo = model.undoLabel
        XCTAssertEqual(model.setBrushEditorValue("tip.size", .number(42)), [])
        XCTAssertEqual(model.brush.tip.size, 42)
        XCTAssertEqual(model.brush.id, "ink-pen")
        model.setBrushEditorValue("glitter", .bool(true))
        XCTAssertNotNil(model.brushSpec?["glitter"])
        XCTAssertNotNil(control(model, "glitter.amount"))
        XCTAssertNotNil(model.brushEditorSectionList.first { $0.id == "specialty" }?.controls.first { $0.path == "glitter" }?.hint)
        model.setBrushEditorValue("glitter", .bool(false))
        XCTAssertNil(model.brushSpec?["glitter"])
        XCTAssertEqual(model.undoLabel, undo)
    }

    func testClampedValuesReportTheirProblems() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let problems = model.setBrushEditorValue("tip.size", .number(100000))
        XCTAssertFalse(problems.isEmpty)
        XCTAssertNotNil(model.error)
        XCTAssertEqual(model.brush.tip.size, MAX_BRUSH_SIZE)
    }

    func testSaveAsKeepsTheEditedBrushInTheLibrary() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        model.setBrushEditorValue("tip.size", .number(33))
        XCTAssertEqual(model.saveBrushAs("My Fat Pen!"), "my-fat-pen")
        XCTAssertEqual(model.brush.id, "my-fat-pen")
        XCTAssertEqual(model.brush.tip.size, 33)
        XCTAssertTrue(model.brushes.contains { $0.id == "my-fat-pen" })
        XCTAssertNil(model.saveBrushAs("   "))
        XCTAssertEqual(brushIdFromName("  --Hello, World--  "), "hello-world")
    }
}
