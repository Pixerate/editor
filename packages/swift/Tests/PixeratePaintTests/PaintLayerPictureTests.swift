import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Pictures of single layers for a layers list (`layerPictures(maxSide:)`).
final class PaintLayerPictureTests: XCTestCase {
    private func paint(_ c: PaintEditorController, _ y: Double, brush: String = "soft-pastel") throws {
        _ = try c.setBrushFacets([:], id: brush)
        let s = try c.beginStroke()
        s.push((0..<24).map { PenPoint(x: 20 + Double($0) * 12, y: y, pressure: 0.8) })
        _ = try s.end()
    }

    /// Two layers, painted near the top and near the bottom, and the top one empty.
    private func painting() throws -> (c: PaintEditorController, top: String, bottom: String, empty: String) {
        let c = try PaintEditorController(width: 320, height: 200)
        try paint(c, 40)
        _ = try c.addLayer(name: "Second")
        try paint(c, 160)
        _ = try c.addLayer(name: "Empty")
        let ids = c.listLayers().map(\.id)
        return (c, ids[2], ids[1], ids[0])
    }

    /// The rows of the picture that hold any paint.
    private func paintedRows(_ p: PaintLayerPicture) -> [Int] {
        let px = p.rgba()
        return (0..<p.height).filter { y in (0..<p.width).contains { px[(y * p.width + $0) * 4 + 3] > 8 } }
    }

    func testEachPictureShowsItsOwnLayerWithoutThePaper() throws {
        let (c, top, bottom, empty) = try painting()
        let pictures = c.layerPictures(maxSide: 80)
        XCTAssertEqual(pictures.count, 3)
        let a = try XCTUnwrap(pictures[top]), b = try XCTUnwrap(pictures[bottom])
        XCTAssertEqual([a.width, a.height], [80, 50])
        XCTAssertFalse(paintedRows(a).isEmpty)
        XCTAssertFalse(paintedRows(b).isEmpty)
        XCTAssertTrue(paintedRows(a).allSatisfy { $0 < 25 })
        XCTAssertTrue(paintedRows(b).allSatisfy { $0 >= 25 })
        XCTAssertFalse(a.isEmpty)
        XCTAssertTrue(try XCTUnwrap(pictures[empty]).isEmpty)
    }

    func testAHiddenFaintLayerIsStillShownInFull() throws {
        let (c, top, _, _) = try painting()
        let before = try XCTUnwrap(c.layerPictures(maxSide: 80)[top]).rgba()
        _ = try c.updateLayer(top, ["visible": .bool(false), "opacity": .number(0.1)])
        XCTAssertEqual(try XCTUnwrap(c.layerPictures(maxSide: 80)[top]).rgba(), before)
    }

    func testOnlyTheLayerThatChangedNeedsDrawingAgain() throws {
        let (c, top, bottom, _) = try painting()
        let before = c.layerPictures(maxSide: 80)
        XCTAssertTrue(try XCTUnwrap(before[top]).isSame(as: try XCTUnwrap(c.layerPictures(maxSide: 80)[top])))
        try c.setActiveLayer(bottom)
        try paint(c, 100)
        let after = c.layerPictures(maxSide: 80)
        XCTAssertTrue(try XCTUnwrap(before[top]).isSame(as: try XCTUnwrap(after[top])))
        XCTAssertFalse(try XCTUnwrap(before[bottom]).isSame(as: try XCTUnwrap(after[bottom])))
        XCTAssertFalse(try XCTUnwrap(after[top]).isSame(as: try XCTUnwrap(c.layerPictures(maxSide: 40)[top])))
    }

    func testAPictureKeepsWhatWasThereAndDrawsOnAnotherThread() throws {
        let (c, _, bottom, _) = try painting()
        let picture = try XCTUnwrap(c.layerPictures(maxSide: 80)[bottom])
        let expected = picture.png()
        try c.setActiveLayer(bottom)
        try paint(c, 100)
        let done = expectation(description: "drawn")
        var drawn: [UInt8] = []
        DispatchQueue.global(qos: .utility).async {
            drawn = picture.png()
            done.fulfill()
        }
        wait(for: [done], timeout: 20)
        XCTAssertEqual(drawn, expected)
    }

    func testAGroupsPictureHoldsItsLayers() throws {
        let c = try PaintEditorController(width: 320, height: 200)
        let group = try c.addLayer(name: "Group", type: "group")
        let inside = try c.addLayer(name: "Inside", parentId: .some(group.id))
        try c.setActiveLayer(inside.id)
        try paint(c, 100)
        let pictures = c.layerPictures(maxSide: 80)
        let picture = try XCTUnwrap(pictures[group.id])
        XCTAssertFalse(picture.isEmpty)
        XCTAssertEqual(picture.rgba(), try XCTUnwrap(pictures[inside.id]).rgba())
    }

    func testAPictureIsNeverLargerThanTheCanvas() throws {
        let c = try PaintEditorController(width: 64, height: 48)
        let picture = try XCTUnwrap(c.layerPictures(maxSide: 500)[c.listLayers()[0].id])
        XCTAssertEqual([picture.width, picture.height], [64, 48])
    }
}
