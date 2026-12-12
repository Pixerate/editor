import XCTest
@testable import PixeratePaint

/// `PaintEditorController.brushThumbnail`: the brush editor's live preview stroke (#1110).
final class BrushThumbnailTests: XCTestCase {
    func testTheActiveBrushIsDrawnWithItsUnsavedEdits() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        _ = try c.setBrushFacets(id: "ink-pen")
        let before = try c.brushThumbnail(width: 240, height: 64)
        XCTAssertEqual(before.width, 240)
        XCTAssertEqual(before.height, 64)
        XCTAssertEqual(before.data.count, 240 * 64 * 4)
        var spec = try XCTUnwrap(c.getBrushSpec())
        var tip = spec["tip"]?.objectValue ?? [:]
        tip["size"] = .number(30)
        spec["tip"] = .object(tip)
        _ = try c.setBrushSpec(spec)
        let after = try c.brushThumbnail(width: 240, height: 64)
        XCTAssertNotEqual(before.data, after.data, "a wider tip draws a different stroke")
        // The saved preset is unchanged, so drawing it by id still gives the old stroke.
        XCTAssertNotEqual(try c.brushThumbnail("pencil-6b", width: 240, height: 64).data, after.data)
    }

    func testTheColourDefaultsToThePaintColour() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        _ = try c.setBrushFacets(id: "ink-pen")
        let paint = try c.brushThumbnail(width: 120, height: 40)
        let red = try c.brushThumbnail(width: 120, height: 40, color: "#ff0000")
        XCTAssertNotEqual(paint.data, red.data)
        XCTAssertEqual(try c.brushThumbnail(width: 120, height: 40, color: c.color).data, paint.data)
    }

    func testAnUnknownIdIsRefused() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        XCTAssertThrowsError(try c.brushThumbnail("no-such-brush")) { e in
            XCTAssertTrue("\(e)".contains("Unknown brush \"no-such-brush\""), "\(e)")
        }
    }
}
