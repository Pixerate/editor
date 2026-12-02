import PixerateCore
import PixerateVector
import XCTest
@testable import PixerateVectorUI

/// The model behind the vector views' `#Preview`s (#909): three shapes, optionally one selected.
@MainActor
final class VectorPreviewSupportTests: XCTestCase {
    func testPreviewDocumentHasThreeShapes() {
        let model = vectorPreviewModel()
        XCTAssertEqual(model.controller.document.nodes.count, 3)
        XCTAssertTrue(model.controller.selectedIds.isEmpty)
    }

    func testSelectFirstSelectsTheSquare() {
        let model = vectorPreviewModel(selectFirst: true)
        XCTAssertEqual(model.controller.selectedIds.count, 1)
        XCTAssertEqual(model.controller.selectedIds.first, model.controller.document.nodes.first?.id)
    }
}
