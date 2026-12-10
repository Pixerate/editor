import Foundation
import PixerateCore
import XCTest
@testable import PixeratePaint

/// A new canvas is a new painting: the top-level fields the editor kept from the opened document
/// because it does not know them (`extensions`) are not written into it (as in the TS `newCanvas`).
final class PaintNewCanvasExtensionsTests: XCTestCase {
    private func opened() throws -> PaintEditorController {
        let c = try PaintEditorController(width: 16, height: 12)
        var json = c.toJSON()
        json["somethingUnknown"] = ["a": 1]
        XCTAssertEqual(try c.loadJSON(.object(json)), [])
        return c
    }

    func testAnOpenedDocumentKeepsItsUnknownFields() throws {
        let c = try opened()
        XCTAssertEqual(c.toJSON()["somethingUnknown"], ["a": 1])
    }

    func testNewCanvasDropsTheUnknownFieldsOfTheOpenedDocument() throws {
        let c = try opened()
        _ = try c.newCanvas(width: 8, height: 8, dpi: nil, paper: nil)
        XCTAssertNil(c.toJSON()["somethingUnknown"])
        XCTAssertNil(c.toJSON(strokes: false)["somethingUnknown"])
    }

    /// As in TS, the unknown fields are not part of the undo step: undoing the new canvas brings the
    /// old painting back without them.
    func testUndoOfANewCanvasDoesNotBringTheUnknownFieldsBack() throws {
        let c = try opened()
        _ = try c.newCanvas(width: 8, height: 8, dpi: nil, paper: nil)
        XCTAssertNotNil(c.undo())
        XCTAssertEqual(c.doc.canvas.width, 16)
        XCTAssertNil(c.toJSON()["somethingUnknown"])
    }
}
