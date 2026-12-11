import PixerateCore
import PixeratePaint
import PixerateRaster
import XCTest
@testable import PixeratePaintUI

/// The colour panel's image paint row (#1092): its state and the fit menu.
@MainActor
final class PaintImagePaintModelTests: XCTestCase {
    func testShowsPreparingThenReadyAndChangesTheFit() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 16, height: 8))
        model.echoClockRunning = false
        XCTAssertNil(model.imagePaint)
        _ = try model.controller.prepareImageSource(id: "remix", name: "Remix", progress: 0.5)
        _ = try model.controller.setImagePaint(image: "remix")
        XCTAssertEqual(model.imagePaintStatusLabel?.label, "Image paint: Remix — preparing 50%")
        XCTAssertEqual(model.imagePaintStatusLabel?.ready, false)
        XCTAssertEqual(model.imagePaintFits.map(\.label), ["Fill", "Fit", "Stretch", "Actual size"])
        let red = [UInt8](repeating: 0, count: 64).enumerated().map { $0.offset % 4 == 0 || $0.offset % 4 == 3 ? UInt8(255) : 0 }
        _ = try model.controller.addImageSource(png: pngDataUrl(4, 4, red), id: "remix")
        XCTAssertEqual(model.imagePaintStatusLabel?.state, "ready")
        model.setImagePaintFit("stretch")
        XCTAssertEqual(model.imagePaint?.fit, "stretch")
        model.setColor("#000000")
        XCTAssertNil(model.imagePaint)
    }
}
