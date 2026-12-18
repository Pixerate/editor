import PixerateColor
import SwiftUI

public extension Color {
    /// Creates a SwiftUI `Color` from any CSS colour string parsed by `PixerateColor`.
    init(pixerateCss css: String, fallback: Color = .purple) {
        if let rgba = parseColor(css) {
            let mapped = toSrgbGamut(rgba)
            self.init(.sRGB, red: mapped.r, green: mapped.g, blue: mapped.b, opacity: mapped.a)
        } else {
            self = fallback
        }
    }

    /// Creates a SwiftUI `Color` from a `PixerateColor.RgbaColor`.
    init(pixerateRgba rgba: RgbaColor) {
        let mapped = toSrgbGamut(rgba)
        self.init(.sRGB, red: mapped.r, green: mapped.g, blue: mapped.b, opacity: mapped.a)
    }
}
