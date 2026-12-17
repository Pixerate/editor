import Foundation
import PixerateCore
import XCTest
@testable import PixeratePaint

final class PreviewBrushPaperTests: XCTestCase {
    /// `preview_brush` draws on another library paper when asked, and leaves the canvas's paper alone.
    func testPreviewsOnAnotherPaperWithoutChangingTheCanvas() async throws {
        let host = try PaintConformanceHost(setup: ["width": 96, "height": 96])
        let before = try host.document().objectValue?["paper"]?.objectValue?["preset"]
        let own = await host.callTool("preview_brush", ["id": "crayon", "width": 96, "height": 32, "color": "#7c3aed"])
        let canvas = await host.callTool("preview_brush", ["id": "crayon", "width": 96, "height": 32, "color": "#7c3aed", "paper": "cotton-canvas"])
        XCTAssertFalse(canvas.isError, "\(canvas.content)")
        XCTAssertEqual(canvas.structuredContent?["paper"], "cotton-canvas")
        XCTAssertEqual(canvas.structuredContent?["color"], "#7c3aed")
        XCTAssertNotEqual("\(own.content)", "\(canvas.content)")
        XCTAssertEqual(try host.document().objectValue?["paper"]?.objectValue?["preset"], before)

        let typo = await host.callTool("preview_brush", ["id": "crayon", "paper": "cotton-canvass"])
        XCTAssertTrue(typo.isError)
        XCTAssertTrue("\(typo.content)".contains("cotton-canvass") && "\(typo.content)".contains("Closest: cotton-canvas."), "\(typo.content)")
    }
}
