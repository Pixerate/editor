import Foundation

private func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
    min(hi, max(lo, v))
}

private let kBands = 7
private let bCoeffs: [Double] = [0.95, 0.92, 0.55, 0.14, 0.03, 0.01, 0.01]
private let gCoeffs: [Double] = [0.04, 0.22, 0.65, 0.95, 0.72, 0.22, 0.03]
private let rCoeffs: [Double] = [0.02, 0.01, 0.03, 0.12, 0.45, 0.88, 0.96]
private let wRCoeffs: [Double] = [0, 0, 0, 0.04, 0.24, 0.44, 0.50]
private let wGCoeffs: [Double] = [0, 0.06, 0.28, 0.52, 0.34, 0.04, 0]
private let wBCoeffs: [Double] = [0.46, 0.44, 0.20, 0.02, 0, 0, 0]

private func kmMixRgba(_ c1: RgbaColor, _ c2: RgbaColor, _ t: Double) -> RgbaColor {
    if t <= 0.001 { return c1 }
    if t >= 0.999 { return c2 }

    let lr1 = clamp(srgbToLinear(c1.r), 0.002, 0.998)
    let lg1 = clamp(srgbToLinear(c1.g), 0.002, 0.998)
    let lb1 = clamp(srgbToLinear(c1.b), 0.002, 0.998)
    let lr2 = clamp(srgbToLinear(c2.r), 0.002, 0.998)
    let lg2 = clamp(srgbToLinear(c2.g), 0.002, 0.998)
    let lb2 = clamp(srgbToLinear(c2.b), 0.002, 0.998)

    var linR = 0.0, linG = 0.0, linB = 0.0
    var sumR = 0.0, sumG = 0.0, sumB = 0.0

    for i in 0..<kBands {
        let denom = rCoeffs[i] + gCoeffs[i] + bCoeffs[i]
        let ref1 = clamp((lr1 * rCoeffs[i] + lg1 * gCoeffs[i] + lb1 * bCoeffs[i]) / denom, 0.002, 0.998)
        let ref2 = clamp((lr2 * rCoeffs[i] + lg2 * gCoeffs[i] + lb2 * bCoeffs[i]) / denom, 0.002, 0.998)
        let ks1 = ((1.0 - ref1) * (1.0 - ref1)) / (2.0 * ref1)
        let ks2 = ((1.0 - ref2) * (1.0 - ref2)) / (2.0 * ref2)
        let ks = ks1 + (ks2 - ks1) * t
        let refl = clamp(1.0 + ks - sqrt(ks * ks + 2.0 * ks), 0.001, 0.999)
        linR += refl * wRCoeffs[i]; sumR += wRCoeffs[i]
        linG += refl * wGCoeffs[i]; sumG += wGCoeffs[i]
        linB += refl * wBCoeffs[i]; sumB += wBCoeffs[i]
    }

    let kmW = clamp(min(t, 1.0 - t) * 4.0, 0.0, 1.0)
    let lab1 = rgbToOklab(c1)
    let lab2 = rgbToOklab(c2)
    let labMid = oklabToRgb(
        OklabColor(
            l: lab1.l + (lab2.l - lab1.l) * t,
            a: lab1.a + (lab2.a - lab1.a) * t,
            b: lab1.b + (lab2.b - lab1.b) * t,
            alpha: 1
        )
    )
    return RgbaColor(
        r: labMid.r * (1.0 - kmW) + linearToSrgb(clamp(linR / sumR, 0, 1)) * kmW,
        g: labMid.g * (1.0 - kmW) + linearToSrgb(clamp(linG / sumG, 0, 1)) * kmW,
        b: labMid.b * (1.0 - kmW) + linearToSrgb(clamp(linB / sumB, 0, 1)) * kmW,
        a: c1.a + (c2.a - c1.a) * t
    )
}

public func mixRgba(
    _ c1: RgbaColor,
    _ c2: RgbaColor,
    t: Double,
    space: GradientInterpolationSpace = .oklab
) -> RgbaColor {
    let alpha = c1.a + (c2.a - c1.a) * t

    switch space {
    case .pigment:
        return kmMixRgba(c1, c2, t)

    case .oklab:
        let lab1 = rgbToOklab(c1)
        let lab2 = rgbToOklab(c2)
        if alpha <= 1e-9 {
            return oklabToRgb(OklabColor(l: lab1.l + (lab2.l - lab1.l) * t, a: 0, b: 0, alpha: 0))
        }
        let l = (lab1.l * lab1.alpha + (lab2.l * lab2.alpha - lab1.l * lab1.alpha) * t) / alpha
        let a = (lab1.a * lab1.alpha + (lab2.a * lab2.alpha - lab1.a * lab1.alpha) * t) / alpha
        let b = (lab1.b * lab1.alpha + (lab2.b * lab2.alpha - lab1.b * lab1.alpha) * t) / alpha
        return oklabToRgb(OklabColor(l: l, a: a, b: b, alpha: alpha))

    case .oklch:
        let lch1 = oklabToOklch(rgbToOklab(c1))
        let lch2 = oklabToOklch(rgbToOklab(c2))
        let h1 = lch1.h
        var h2 = lch2.h
        let diff = h2 - h1
        if diff > 180.0 { h2 -= 360.0 } else if diff < -180.0 { h2 += 360.0 }
        let h = (((h1 + (h2 - h1) * t).truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)
        if alpha <= 1e-9 {
            let l = lch1.l + (lch2.l - lch1.l) * t
            return oklabToRgb(oklchToOklab(OklchColor(l: l, c: 0, h: 0, alpha: 0)))
        }
        let l = (lch1.l * lch1.alpha + (lch2.l * lch2.alpha - lch1.l * lch1.alpha) * t) / alpha
        let c = (lch1.c * lch1.alpha + (lch2.c * lch2.alpha - lch1.c * lch1.alpha) * t) / alpha
        return oklabToRgb(oklchToOklab(OklchColor(l: l, c: c, h: h, alpha: alpha)))

    case .srgbLinear:
        let lr1 = srgbToLinear(c1.r), lg1 = srgbToLinear(c1.g), lb1 = srgbToLinear(c1.b)
        let lr2 = srgbToLinear(c2.r), lg2 = srgbToLinear(c2.g), lb2 = srgbToLinear(c2.b)
        if alpha <= 1e-9 {
            return RgbaColor(
                r: linearToSrgb(lr1 + (lr2 - lr1) * t),
                g: linearToSrgb(lg1 + (lg2 - lg1) * t),
                b: linearToSrgb(lb1 + (lb2 - lb1) * t),
                a: 0
            )
        }
        let r = (lr1 * c1.a + (lr2 * c2.a - lr1 * c1.a) * t) / alpha
        let g = (lg1 * c1.a + (lg2 * c2.a - lg1 * c1.a) * t) / alpha
        let b = (lb1 * c1.a + (lb2 * c2.a - lb1 * c1.a) * t) / alpha
        return RgbaColor(r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(b), a: alpha)

    case .srgb:
        if alpha <= 1e-9 {
            return RgbaColor(r: c1.r + (c2.r - c1.r) * t, g: c1.g + (c2.g - c1.g) * t, b: c1.b + (c2.b - c1.b) * t, a: 0)
        }
        return RgbaColor(
            r: (c1.r * c1.a + (c2.r * c2.a - c1.r * c1.a) * t) / alpha,
            g: (c1.g * c1.a + (c2.g * c2.a - c1.g * c1.a) * t) / alpha,
            b: (c1.b * c1.a + (c2.b * c2.a - c1.b * c1.a) * t) / alpha,
            a: alpha
        )
    }
}

public func mixColors(
    _ from: String?,
    to: String?,
    t: Double,
    space: GradientInterpolationSpace = .oklab
) -> String? {
    guard let c1 = parseColor(from), let c2 = parseColor(to) else { return nil }
    return formatHex(mixRgba(c1, c2, t: t, space: space))
}

public func sampleGradientStops(
    _ stopsIn: [ColorGradientStop],
    at t: Double,
    space: GradientInterpolationSpace = .oklab
) -> RgbaColor {
    let stops = stopsIn.sorted { $0.offset < $1.offset }
    guard let first = stops.first else {
        return RgbaColor(r: 0.42, g: 0.05, b: 0.68, a: 1)
    }
    if stops.count == 1 {
        let c = parseColor(first.color) ?? RgbaColor(r: 0.42, g: 0.05, b: 0.68, a: 1)
        return RgbaColor(r: c.r, g: c.g, b: c.b, a: c.a * first.alpha)
    }
    let u = clamp(t, 0, 1)
    if u <= first.offset {
        let c = parseColor(first.color) ?? RgbaColor(r: 0, g: 0, b: 0, a: 1)
        return RgbaColor(r: c.r, g: c.g, b: c.b, a: c.a * first.alpha)
    }
    if let last = stops.last, u >= last.offset {
        let c = parseColor(last.color) ?? RgbaColor(r: 0, g: 0, b: 0, a: 1)
        return RgbaColor(r: c.r, g: c.g, b: c.b, a: c.a * last.alpha)
    }
    for i in 0..<(stops.count - 1) {
        let a = stops[i]
        let b = stops[i + 1]
        if u <= b.offset {
            let span = max(1e-6, b.offset - a.offset)
            let mid = clamp(a.midpoint, 0.05, 0.95)
            let rawLocal = clamp((u - a.offset) / span, 0, 1)
            let local = abs(mid - 0.5) < 1e-4 ? rawLocal : pow(rawLocal, log(0.5) / log(mid))
            let ca0 = parseColor(a.color) ?? RgbaColor(r: 0, g: 0, b: 0, a: 1)
            let cb0 = parseColor(b.color) ?? RgbaColor(r: 0, g: 0, b: 0, a: 1)
            let ca = RgbaColor(r: ca0.r, g: ca0.g, b: ca0.b, a: ca0.a * a.alpha)
            let cb = RgbaColor(r: cb0.r, g: cb0.g, b: cb0.b, a: cb0.a * b.alpha)
            return mixRgba(ca, cb, t: local, space: space)
        }
    }
    return RgbaColor(r: 0, g: 0, b: 0, a: 1)
}
