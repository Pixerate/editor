import PixerateCore
import PixeratePaint
import SwiftUI

#if DEBUG
/// Models shared by the paint views' `#Preview`s (#909): a small painting with a couple of strokes.
@MainActor
func paintPreviewModel(width: Double = 320, height: Double = 220, authoring: Bool = false, director: Bool = false) -> PaintEditorModel {
    let controller = try! PaintEditorController(width: width, height: height, authoredEffects: authoring ? .author : .replay)
    // With `director`, agents' strokes through the registry are painted live by their cursors.
    let model = try! PaintEditorModel(controller: controller, director: director ? PaintDirector(controller: controller, options: PaintDirectorOptions(linger: 0)) : nil)
    _ = try? controller.setColor("#2563eb")
    _ = try? controller.paintStroke(PaintStrokeInit(seed: 1), points: (0...24).map { i in
        PenPoint(x: 30 + Double(i) * 11, y: height * 0.55 + 40 * sin(Double(i) / 5), pressure: 0.4 + 0.5 * sin(Double(i) / 24 * Double.pi))
    })
    _ = try? controller.setColor("#e11d48")
    _ = try? controller.paintStroke(PaintStrokeInit(seed: 2), points: (0...16).map { i in
        PenPoint(x: 60 + Double(i) * 12, y: height * 0.3, pressure: 0.6)
    })
    return model
}
#endif
