import Foundation

public struct HarmonyColor: Equatable, Hashable, Sendable, Codable {
    public var color: String
    public var angle: Double

    public init(color: String, angle: Double) {
        self.color = color
        self.angle = angle
    }
}

private let rybStops: [(Double, Double)] = [
    (0, 0), (60, 30), (120, 60), (180, 120), (240, 240), (300, 280), (360, 360)
]

private func mod360(_ v: Double) -> Double {
    ((v.truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)
}

private func piecewiseRyb(_ v: Double, forward: Bool) -> Double {
    let x = mod360(v)
    for i in 1..<rybStops.count {
        let a = rybStops[i - 1]
        let b = rybStops[i]
        let aFrom = forward ? a.0 : a.1
        let bFrom = forward ? b.0 : b.1
        let aTo = forward ? a.1 : a.0
        let bTo = forward ? b.1 : b.0
        if x <= bFrom {
            return aTo + ((x - aFrom) / (bFrom - aFrom)) * (bTo - aTo)
        }
    }
    return x
}

public func wheelToHue(_ angle: Double, wheel: ColorWheel) -> Double {
    wheel == .rgb ? mod360(angle) : piecewiseRyb(angle, forward: true)
}

public func hueToWheel(_ hue: Double, wheel: ColorWheel) -> Double {
    wheel == .rgb ? mod360(hue) : piecewiseRyb(hue, forward: false)
}

public func colorHarmony(
    _ base: String,
    kind: HarmonyKind,
    wheel: ColorWheel = .ryb,
    spread: Double = 30.0
) -> [HarmonyColor]? {
    guard let rgb = parseColor(base) else { return nil }
    let baseRgb = toSrgbGamut(RgbaColor(r: rgb.r, g: rgb.g, b: rgb.b, a: 1))
    let hsv = rgbToHsv(baseRgb)
    let start = hueToWheel(hsv.h, wheel: wheel)

    if kind == .monochromatic {
        let hsl = rgbToHsl(baseRgb)
        let steps = [0.0, -0.3, -0.15, 0.15, 0.3]
        return steps.map { d in
            let c = d == 0
                ? baseRgb
                : hslToRgb(HslColor(h: hsl.h, s: hsl.s, l: min(0.97, max(0.03, hsl.l + d)), alpha: 1))
            return HarmonyColor(color: formatHex(c), angle: (start * 10.0).rounded() / 10.0)
        }
    }

    let offsets: [Double]
    switch kind {
    case .complementary: offsets = [0, 180]
    case .splitComplementary: offsets = [0, 180 - spread, 180 + spread]
    case .analogous: offsets = [0, -spread, spread]
    case .triadic: offsets = [0, 120, 240]
    case .tetradic: offsets = [0, 60, 180, 240]
    case .square: offsets = [0, 90, 180, 270]
    case .monochromatic: offsets = [0]
    }

    return offsets.enumerated().map { idx, offset in
        if idx == 0 {
            return HarmonyColor(color: formatHex(baseRgb), angle: (start * 10.0).rounded() / 10.0)
        }
        let a = mod360(start + offset)
        let c = hsvToRgb(HsvColor(h: wheelToHue(a, wheel: wheel), s: hsv.s, v: hsv.v, alpha: 1))
        return HarmonyColor(color: formatHex(c), angle: (a * 10.0).rounded() / 10.0)
    }
}
