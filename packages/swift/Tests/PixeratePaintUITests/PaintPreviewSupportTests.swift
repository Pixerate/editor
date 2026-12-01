import PixerateCore
import PixeratePaint
import XCTest
@testable import PixeratePaintUI

/// The models behind the paint views' `#Preview`s (#909) build and hold what the previews show.
@MainActor
final class PaintPreviewSupportTests: XCTestCase {
    func testPreviewPaintingHasTwoStrokes() {
        let model = paintPreviewModel(width: 200, height: 120)
        XCTAssertEqual(model.controller.strokes.count, 2)
        XCTAssertNil(model.authoringEditor)
    }

    func testAuthoringPreviewOpensTheBlankTemplate() async {
        let model = paintPreviewModel(width: 64, height: 48, authoring: true)
        model.controller.authoredEffectsGPU = false
        await model.openEffectAuthoring("pixel.blank")
        XCTAssertNotNil(model.authoringEditor, "the authoring previews show an editor once pixel.blank opens")
        XCTAssertEqual(model.authoringFrom, "pixel.blank")
    }
}
