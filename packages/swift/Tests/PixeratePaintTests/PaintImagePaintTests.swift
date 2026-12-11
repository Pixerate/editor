import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Image paint (#1092): a reference image painted into view, its preparing state, saving and the canvas snapshot.
final class PaintImagePaintTests: XCTestCase {
    private let line = [PenPoint(x: 2, y: 8), PenPoint(x: 30, y: 8)]

    /// 32 × 16: red on the left half, blue on the right.
    private func halves() -> String {
        var data = [UInt8](repeating: 0, count: 32 * 16 * 4)
        for y in 0..<16 { for x in 0..<32 { let i = (y * 32 + x) * 4; data[i] = x < 16 ? 255 : 0; data[i + 2] = x < 16 ? 0 : 255; data[i + 3] = 255 } }
        return pngDataUrl(32, 16, data)
    }

    private func pixel(_ c: PaintEditorController, _ x: Int, _ y: Int) -> [UInt8] {
        let img = c.compositePixels(paper: false)
        let i = (y * img.width + x) * 4
        return Array(img.data[i..<(i + 4)])
    }

    func testPlacementMatchesTheCore() {
        XCTAssertTrue(imagePaintPlacement(10, 10, 40, 20, "fill") == (0, -10, 40, 40))
        XCTAssertTrue(imagePaintPlacement(10, 10, 40, 20, "fit") == (10, 0, 20, 20))
        XCTAssertTrue(imagePaintPlacement(10, 10, 40, 20, "stretch") == (0, 0, 40, 20))
        XCTAssertTrue(imagePaintPlacement(10, 10, 40, 20, "none") == (0, 0, 10, 10))
    }

    func testRefusesStrokesWhilePreparingThenPaintsTheImage() throws {
        let c = try PaintEditorController(width: 32, height: 16, brushId: "ink-pen")
        _ = try c.prepareImageSource(id: "remix", name: "Remix", progress: 0.4)
        let chosen = try c.setImagePaint(image: "remix", fit: "stretch")
        XCTAssertEqual(chosen.state, "preparing")
        XCTAssertEqual(imagePaintStatus(chosen)?.label, "Image paint: Remix — preparing 40%")
        XCTAssertThrowsError(try c.paintStroke(PaintStrokeInit(seed: 1), points: line)) { e in
            XCTAssertTrue("\(e)".contains("The image \"Remix\" is still being prepared (40%)"))
        }
        try c.addImageSource(png: halves(), id: "remix")
        XCTAssertEqual(c.getImagePaint()?.state, "ready")
        XCTAssertNil(c.getImagePaint()?.blocked)
        _ = try c.paintStroke(PaintStrokeInit(seed: 1), points: line)
        XCTAssertEqual(pixel(c, 6, 8), [255, 0, 0, 255])
        XCTAssertEqual(pixel(c, 26, 8), [0, 0, 255, 255])
        XCTAssertThrowsError(try c.removeImageSource("remix"))
    }

    func testTheImageIsSavedWithThePainting() throws {
        let c = try PaintEditorController(width: 32, height: 16, brushId: "ink-pen")
        try c.addImageSource(png: halves())
        let saved = JSONValue.object(c.toJSON())
        XCTAssertNotNil(saved.objectValue?["paintImages"]?.objectValue?["img1"])
        let d = try PaintEditorController(width: 32, height: 16, brushId: "ink-pen")
        XCTAssertEqual(try d.loadJSON(saved), [])
        XCTAssertEqual(d.listImageSources().first?["state"], "ready")
        _ = try d.setImagePaint(image: "img1", fit: "stretch")
        _ = try d.paintStroke(PaintStrokeInit(seed: 1), points: line)
        XCTAssertEqual(pixel(d, 6, 8), [255, 0, 0, 255])
    }

    func testTheSnapshotHashFollowsThePaint() throws {
        let c = try PaintEditorController(width: 32, height: 16, brushId: "ink-pen")
        let before = try c.canvasSnapshot(maxSide: 16)
        XCTAssertEqual(before["width"], 16)
        XCTAssertEqual(try c.canvasSnapshot(maxSide: 16)["hash"], before["hash"])
        _ = try c.paintStroke(PaintStrokeInit(color: "#336699", seed: 1), points: line)
        XCTAssertNotEqual(try c.canvasSnapshot()["hash"], before["hash"])
        XCTAssertThrowsError(try c.canvasSnapshot(belowActive: true, layerIds: ["x"]))
    }
}
