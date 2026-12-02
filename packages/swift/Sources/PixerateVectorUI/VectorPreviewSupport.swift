import PixerateCore
import PixerateVector
import SwiftUI

#if DEBUG
/// A vector editor with a few shapes, shared by the vector views' `#Preview`s (#909).
@MainActor
func vectorPreviewModel(selectFirst: Bool = false) -> VectorEditorModel {
    let model = try! VectorEditorModel()
    let c = model.controller
    let square = try? c.addPath("M40 40 H200 V160 H40 Z", style: ["fill": "#2563eb"], name: "Square")
    _ = try? c.addPath("M260 100 a60 60 0 1 0 120 0 a60 60 0 1 0 -120 0 Z", style: ["fill": "#f59e0b", "stroke": "#78350f", "strokeWidth": 4], name: "Circle")
    _ = try? c.addPath("M120 300 L220 200 L320 300 Z", style: ["fill": "#10b981"], name: "Triangle")
    c.select(selectFirst ? square.map { [$0] } ?? [] : [])
    return model
}
#endif
