import Foundation

public struct ColorPickerState: Equatable, Hashable, Sendable, Codable {
    public var h: Double
    public var s: Double
    public var v: Double
    public var alpha: Double

    public init(h: Double = 274, s: Double = 0.92, v: Double = 0.68, alpha: Double = 1) {
        self.h = h
        self.s = s
        self.v = v
        self.alpha = alpha
    }

    private static func clamp(_ val: Double, _ minVal: Double, _ maxVal: Double) -> Double {
        max(minVal, min(maxVal, val))
    }

    public static func fromColor(_ input: String?, previous: ColorPickerState? = nil) -> ColorPickerState? {
        guard let rgba = parseColor(input) else { return nil }
        let clamped = toSrgbGamut(rgba)
        let hsv = rgbToHsv(clamped)
        var h = hsv.h
        var s = hsv.s
        let v = hsv.v
        if let prev = previous {
            if v <= 0.0001 {
                h = prev.h
                s = prev.s
            } else if s <= 0.0001 {
                h = prev.h
            }
        }
        return ColorPickerState(
            h: clamp(h, 0, 360).truncatingRemainder(dividingBy: 360),
            s: clamp(s, 0, 1),
            v: clamp(v, 0, 1),
            alpha: clamp(rgba.a, 0, 1)
        )
    }

    public func toHex(forceAlpha: Bool = false) -> String {
        let rgba = hsvToRgb(HsvColor(h: h, s: s, v: v, alpha: alpha))
        let hex = formatHex(rgba)
        if forceAlpha && hex.count == 7 {
            return hex + "ff"
        }
        return hex
    }

    public func updatingArea(x: Double, y: Double) -> ColorPickerState {
        var next = self
        next.s = Self.clamp(x, 0, 1)
        next.v = Self.clamp(1.0 - y, 0, 1)
        return next
    }

    public func updatingHue(_ t: Double) -> ColorPickerState {
        var next = self
        let ct = Self.clamp(t, 0, 1)
        next.h = ct >= 1.0 ? 0.0 : ct * 360.0
        return next
    }

    public func updatingAlpha(_ t: Double) -> ColorPickerState {
        var next = self
        next.alpha = Self.clamp(t, 0, 1)
        return next
    }
}
