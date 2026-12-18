import Foundation

// MARK: - Transfer & Colour Space Conversions

public func srgbToLinear(_ v: Double) -> Double {
    let sign = v < 0 ? -1.0 : 1.0
    let absV = abs(v)
    return sign * (absV <= 0.04045 ? absV / 12.92 : pow((absV + 0.055) / 1.055, 2.4))
}

public func linearToSrgb(_ v: Double) -> Double {
    let sign = v < 0 ? -1.0 : 1.0
    let absV = abs(v)
    return sign * (absV <= 0.0031308 ? 12.92 * absV : 1.055 * pow(absV, 1.0 / 2.4) - 0.055)
}

public func rgbToHsl(_ rgba: RgbaColor) -> HslColor {
    let mx = max(rgba.r, rgba.g, rgba.b)
    let mn = min(rgba.r, rgba.g, rgba.b)
    let d = mx - mn
    let l = (mx + mn) / 2.0
    var h = 0.0
    if d > 0 {
        if mx == rgba.r {
            h = 60.0 * (((rgba.g - rgba.b) / d).truncatingRemainder(dividingBy: 6.0))
        } else if mx == rgba.g {
            h = 60.0 * ((rgba.b - rgba.r) / d + 2.0)
        } else {
            h = 60.0 * ((rgba.r - rgba.g) / d + 4.0)
        }
    }
    if h < 0 { h += 360.0 }
    let s = d == 0 ? 0.0 : d / (1.0 - abs(2.0 * l - 1.0))
    return HslColor(h: h, s: s, l: l, alpha: rgba.a)
}

public func hslToRgb(_ hsla: HslColor) -> RgbaColor {
    let hh = (((hsla.h.truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)) / 60.0
    let c = (1.0 - abs(2.0 * hsla.l - 1.0)) * hsla.s
    let x = c * (1.0 - abs(hh.truncatingRemainder(dividingBy: 2.0) - 1.0))
    let m = hsla.l - c / 2.0
    let (r, g, b): (Double, Double, Double)
    if hh < 1 { (r, g, b) = (c, x, 0) }
    else if hh < 2 { (r, g, b) = (x, c, 0) }
    else if hh < 3 { (r, g, b) = (0, c, x) }
    else if hh < 4 { (r, g, b) = (0, x, c) }
    else if hh < 5 { (r, g, b) = (x, 0, c) }
    else { (r, g, b) = (c, 0, x) }
    return RgbaColor(r: r + m, g: g + m, b: b + m, a: hsla.alpha)
}

public func rgbToHsv(_ rgba: RgbaColor) -> HsvColor {
    let mx = max(rgba.r, rgba.g, rgba.b)
    let mn = min(rgba.r, rgba.g, rgba.b)
    let d = mx - mn
    var h = 0.0
    if d > 0 {
        if mx == rgba.r {
            h = 60.0 * (((rgba.g - rgba.b) / d).truncatingRemainder(dividingBy: 6.0))
        } else if mx == rgba.g {
            h = 60.0 * ((rgba.b - rgba.r) / d + 2.0)
        } else {
            h = 60.0 * ((rgba.r - rgba.g) / d + 4.0)
        }
    }
    if h < 0 { h += 360.0 }
    let s = mx == 0 ? 0.0 : d / mx
    return HsvColor(h: h, s: s, v: mx, alpha: rgba.a)
}

public func hsvToRgb(_ hsva: HsvColor) -> RgbaColor {
    let hh = (((hsva.h.truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)) / 60.0
    let c = hsva.v * hsva.s
    let x = c * (1.0 - abs(hh.truncatingRemainder(dividingBy: 2.0) - 1.0))
    let m = hsva.v - c
    let (r, g, b): (Double, Double, Double)
    if hh < 1 { (r, g, b) = (c, x, 0) }
    else if hh < 2 { (r, g, b) = (x, c, 0) }
    else if hh < 3 { (r, g, b) = (0, c, x) }
    else if hh < 4 { (r, g, b) = (0, x, c) }
    else if hh < 5 { (r, g, b) = (x, 0, c) }
    else { (r, g, b) = (c, 0, x) }
    return RgbaColor(r: r + m, g: g + m, b: b + m, a: hsva.alpha)
}

public func rgbToOklab(_ rgba: RgbaColor) -> OklabColor {
    let lr = srgbToLinear(rgba.r)
    let lg = srgbToLinear(rgba.g)
    let lb = srgbToLinear(rgba.b)
    let l = cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    let m = cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    let s = cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    return OklabColor(
        l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        alpha: rgba.a
    )
}

public func oklabToRgb(_ lab: OklabColor) -> RgbaColor {
    let l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b
    let m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b
    let s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b
    let l = l_ * l_ * l_
    let m = m_ * m_ * m_
    let s = s_ * s_ * s_
    return RgbaColor(
        r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
        a: lab.alpha
    )
}

public func oklabToOklch(_ lab: OklabColor) -> OklchColor {
    let c = hypot(lab.a, lab.b)
    var h = 0.0
    if c >= 1e-6 {
        h = (atan2(lab.b, lab.a) * 180.0) / .pi
        if h < 0 { h += 360.0 }
        if h >= 360.0 { h -= 360.0 }
    }
    return OklchColor(l: lab.l, c: c, h: h, alpha: lab.alpha)
}

public func oklchToOklab(_ lch: OklchColor) -> OklabColor {
    let rad = (lch.h * .pi) / 180.0
    return OklabColor(
        l: lch.l,
        a: lch.c * cos(rad),
        b: lch.c * sin(rad),
        alpha: lch.alpha
    )
}

public func linearSrgbToDisplayP3(_ rgb: RgbaColor) -> RgbaColor {
    RgbaColor(
        r: 0.8224619687143625 * rgb.r + 0.17753803128563805 * rgb.g + 5.551115123125783e-17 * rgb.b,
        g: 0.03319419885096158 * rgb.r + 0.9668058011490385 * rgb.g - 2.42861286636753e-17 * rgb.b,
        b: 0.01708263072112003 * rgb.r + 0.07239744066396339 * rgb.g + 0.9105199286149164 * rgb.b,
        a: rgb.a
    )
}

public func displayP3ToLinearSrgb(_ rgb: RgbaColor) -> RgbaColor {
    RgbaColor(
        r: 1.2249401762805596 * rgb.r - 0.22494017628055984 * rgb.g - 1.1102230246251565e-16 * rgb.b,
        g: -0.042056954709688066 * rgb.r + 1.042056954709688 * rgb.g + 2.0816681711721685e-17 * rgb.b,
        b: -0.019637554590334436 * rgb.r - 0.07863604555063179 * rgb.g + 1.0982736001409663 * rgb.b,
        a: rgb.a
    )
}

// MARK: - Gamut & Perceptual Distance

private func clamp01(_ v: Double) -> Double {
    min(1.0, max(0.0, v))
}

public func inSrgbGamut(_ c: RgbaColor, epsilon: Double = 1e-5) -> Bool {
    c.r >= -epsilon && c.r <= 1.0 + epsilon &&
    c.g >= -epsilon && c.g <= 1.0 + epsilon &&
    c.b >= -epsilon && c.b <= 1.0 + epsilon
}

public func deltaEOK(_ a: RgbaColor, _ b: RgbaColor) -> Double {
    let la = rgbToOklab(a)
    let lb = rgbToOklab(b)
    return sqrt(pow(la.l - lb.l, 2) + pow(la.a - lb.a, 2) + pow(la.b - lb.b, 2))
}

public func toSrgbGamut(_ c: RgbaColor) -> RgbaColor {
    let lch = oklabToOklch(rgbToOklab(c))
    if lch.l >= 1.0 { return RgbaColor(r: 1, g: 1, b: 1, a: c.a) }
    if lch.l <= 0.0 { return RgbaColor(r: 0, g: 0, b: 0, a: c.a) }
    if inSrgbGamut(c) {
        return RgbaColor(r: clamp01(c.r), g: clamp01(c.g), b: clamp01(c.b), a: c.a)
    }

    var low = 0.0
    var high = lch.c
    var clippedCandidate = RgbaColor(r: clamp01(c.r), g: clamp01(c.g), b: clamp01(c.b), a: c.a)
    let jnd = 0.02
    let eps = 0.0001

    for _ in 0..<30 {
        let mid = (low + high) / 2.0
        let candidate = oklabToRgb(oklchToOklab(OklchColor(l: lch.l, c: mid, h: lch.h, alpha: c.a)))
        let clipped = RgbaColor(r: clamp01(candidate.r), g: clamp01(candidate.g), b: clamp01(candidate.b), a: c.a)
        clippedCandidate = clipped
        let dE = deltaEOK(candidate, clipped)
        if dE < jnd {
            if jnd - dE < eps { return clipped }
            low = mid
        } else {
            high = mid
        }
        if high - low < 1e-4 { break }
    }
    return clippedCandidate
}

// MARK: - CSS Named Colours

public let cssNamedColors: [String: String] = [
    "aliceblue": "#f0f8ff", "antiquewhite": "#faebd7", "aqua": "#00ffff", "aquamarine": "#7fffd4",
    "azure": "#f0ffff", "beige": "#f5f5dc", "bisque": "#ffe4c4", "black": "#000000",
    "blanchedalmond": "#ffebcd", "blue": "#0000ff", "blueviolet": "#8a2be2", "brown": "#a52a2a",
    "burlywood": "#deb887", "cadetblue": "#5f9ea0", "chartreuse": "#7fff00", "chocolate": "#d2691e",
    "coral": "#ff7f50", "cornflowerblue": "#6495ed", "cornsilk": "#fff8dc", "crimson": "#dc143c",
    "cyan": "#00ffff", "darkblue": "#00008b", "darkcyan": "#008b8b", "darkgoldenrod": "#b8860b",
    "darkgray": "#a9a9a9", "darkgreen": "#006400", "darkgrey": "#a9a9a9", "darkkhaki": "#bdb76b",
    "darkmagenta": "#8b008b", "darkolivegreen": "#556b2f", "darkorange": "#ff8c00", "darkorchid": "#9932cc",
    "darkred": "#8b0000", "darksalmon": "#e9967a", "darkseagreen": "#8fbc8f", "darkslateblue": "#483d8b",
    "darkslategray": "#2f4f4f", "darkslategrey": "#2f4f4f", "darkturquoise": "#00ced1", "darkviolet": "#9400d3",
    "deeppink": "#ff1493", "deepskyblue": "#00bfff", "dimgray": "#696969", "dimgrey": "#696969",
    "dodgerblue": "#1e90ff", "firebrick": "#b22222", "floralwhite": "#fffaf0", "forestgreen": "#228b22",
    "fuchsia": "#ff00ff", "gainsboro": "#dcdcdc", "ghostwhite": "#f8f8ff", "gold": "#ffd700",
    "goldenrod": "#daa520", "gray": "#808080", "green": "#008000", "greenyellow": "#adff2f",
    "grey": "#808080", "honeydew": "#f0fff0", "hotpink": "#ff69b4", "indianred": "#cd5c5c",
    "indigo": "#4b0082", "ivory": "#fffff0", "khaki": "#f0e68c", "lavender": "#e6e6fa",
    "lavenderblush": "#fff0f5", "lawngreen": "#7cfc00", "lemonchiffon": "#fffacd", "lightblue": "#add8e6",
    "lightcoral": "#f08080", "lightcyan": "#e0ffff", "lightgoldenrodyellow": "#fafad2", "lightgray": "#d3d3d3",
    "lightgreen": "#90ee90", "lightgrey": "#d3d3d3", "lightpink": "#ffb6c1", "lightsalmon": "#ffa07a",
    "lightseagreen": "#20b2aa", "lightskyblue": "#87cefa", "lightslategray": "#778899", "lightslategrey": "#778899",
    "lightsteelblue": "#b0c4de", "lightyellow": "#ffffe0", "lime": "#00ff00", "limegreen": "#32cd32",
    "linen": "#faf0e6", "magenta": "#ff00ff", "maroon": "#800000", "mediumaquamarine": "#66cdaa",
    "mediumblue": "#0000cd", "mediumorchid": "#ba55d3", "mediumpurple": "#9370db", "mediumseagreen": "#3cb371",
    "mediumslateblue": "#7b68ee", "mediumspringgreen": "#00fa9a", "mediumturquoise": "#48d1cc", "mediumvioletred": "#c71585",
    "midnightblue": "#191970", "mintcream": "#f5fffa", "mistyrose": "#ffe4e1", "moccasin": "#ffe4b5",
    "navajowhite": "#ffdead", "navy": "#000080", "oldlace": "#fdf5e6", "olive": "#808000",
    "olivedrab": "#6b8e23", "orange": "#ffa500", "orangered": "#ff4500", "orchid": "#da70d6",
    "palegoldenrod": "#eee8aa", "palegreen": "#98fb98", "paleturquoise": "#afeeee", "palevioletred": "#db7093",
    "papayawhip": "#ffefd5", "peachpuff": "#ffdab9", "peru": "#cd853f", "pink": "#ffc0cb",
    "plum": "#dda0dd", "powderblue": "#b0e0e6", "purple": "#800080", "rebeccapurple": "#663399",
    "red": "#ff0000", "rosybrown": "#bc8f8f", "royalblue": "#4169e1", "saddlebrown": "#8b4513",
    "salmon": "#fa8072", "sandybrown": "#f4a460", "seagreen": "#2e8b57", "seashell": "#fff5ee",
    "sienna": "#a0522d", "silver": "#c0c0c0", "skyblue": "#87ceeb", "slateblue": "#6a5acd",
    "slategray": "#708090", "slategrey": "#708090", "snow": "#fffafa", "springgreen": "#00ff7f",
    "steelblue": "#4682b4", "tan": "#d2b48c", "teal": "#008080", "thistle": "#d8bfd8",
    "tomato": "#ff6347", "transparent": "#00000000", "turquoise": "#40e0d0", "violet": "#ee82ee",
    "wheat": "#f5deb3", "white": "#ffffff", "whitesmoke": "#f5f5f5", "yellow": "#ffff00", "yellowgreen": "#9acd32"
]

// MARK: - Parsing & Formatting

private func parseHex(_ raw: String) -> RgbaColor? {
    let hex = String(raw.dropFirst())
    let chars = Array(hex)
    switch chars.count {
    case 3, 4:
        let expanded = chars.map { "\($0)\($0)" }.joined()
        return parseHex("#" + expanded)
    case 6, 8:
        guard let value = UInt64(hex, radix: 16) else { return nil }
        if chars.count == 6 {
            return RgbaColor(
                r: Double((value >> 16) & 0xff) / 255.0,
                g: Double((value >> 8) & 0xff) / 255.0,
                b: Double(value & 0xff) / 255.0,
                a: 1.0
            )
        } else {
            return RgbaColor(
                r: Double((value >> 24) & 0xff) / 255.0,
                g: Double((value >> 16) & 0xff) / 255.0,
                b: Double((value >> 8) & 0xff) / 255.0,
                a: Double(value & 0xff) / 255.0
            )
        }
    default:
        return nil
    }
}

private func parsePercentOrNumber(_ v: String, scale: Double) -> Double? {
    let text = v.trimmingCharacters(in: .whitespacesAndNewlines)
    let isPct = text.hasSuffix("%")
    guard let num = Double(isPct ? String(text.dropLast()) : text), num.isFinite else { return nil }
    return isPct ? num / 100.0 : num / scale
}

private func parseAlpha(_ v: String?) -> Double? {
    guard let raw = v?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else { return 1.0 }
    let isPct = raw.hasSuffix("%")
    guard let num = Double(isPct ? String(raw.dropLast()) : raw), num.isFinite else { return nil }
    return clamp01(isPct ? num / 100.0 : num)
}

private func parseAngle(_ v: String) -> Double? {
    let text = v.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if text.hasSuffix("deg"), let num = Double(text.dropLast(3)), num.isFinite { return num }
    if text.hasSuffix("turn"), let num = Double(text.dropLast(4)), num.isFinite { return num * 360.0 }
    if text.hasSuffix("rad"), let num = Double(text.dropLast(3)), num.isFinite { return (num * 180.0) / .pi }
    if let num = Double(text), num.isFinite { return num }
    return nil
}

private func splitParts(_ inner: String) -> (parts: [String], alphaPart: String?) {
    if let slash = inner.firstIndex(of: "/") {
        let main = String(inner[..<slash])
        let alpha = String(inner[inner.index(after: slash)...])
        let parts = main.split { $0.isWhitespace || $0 == "," }.map(String.init)
        return (parts, alpha)
    }
    let parts = inner.split { $0.isWhitespace || $0 == "," }.map(String.init)
    return (parts, nil)
}

private func unwrapFunction(_ text: String, prefixes: [String]) -> String? {
    let lower = text.lowercased()
    for p in prefixes {
        if lower.hasPrefix(p + "("), text.hasSuffix(")") {
            let start = text.index(text.startIndex, offsetBy: p.count + 1)
            let end = text.index(before: text.endIndex)
            let inner = String(text[start..<end])
            if !inner.contains("(") && !inner.contains(")") { return inner }
        }
    }
    return nil
}

public func parseColor(_ input: String?) -> RgbaColor? {
    guard let raw = input else { return nil }
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, text.count <= 200 else { return nil }
    let lower = text.lowercased()

    if let namedHex = cssNamedColors[lower] {
        return parseHex(namedHex)
    }

    if text.hasPrefix("#") {
        return parseHex(text)
    }

    if let inner = unwrapFunction(text, prefixes: ["rgba", "rgb"]) {
        var (parts, alphaPart) = splitParts(inner)
        var alphaVal: Double? = 1.0
        if let ap = alphaPart { alphaVal = parseAlpha(ap) }
        else if parts.count == 4 { alphaVal = parseAlpha(parts.removeLast()) }
        guard parts.count == 3, let a = alphaVal,
              let r = parsePercentOrNumber(parts[0], scale: 255.0),
              let g = parsePercentOrNumber(parts[1], scale: 255.0),
              let b = parsePercentOrNumber(parts[2], scale: 255.0)
        else { return nil }
        return RgbaColor(r: r, g: g, b: b, a: a)
    }

    if let inner = unwrapFunction(text, prefixes: ["hsla", "hsl"]) {
        var (parts, alphaPart) = splitParts(inner)
        var alphaVal: Double? = 1.0
        if let ap = alphaPart { alphaVal = parseAlpha(ap) }
        else if parts.count == 4 { alphaVal = parseAlpha(parts.removeLast()) }
        guard parts.count == 3, let a = alphaVal,
              let h = parseAngle(parts[0]),
              let s = parsePercentOrNumber(parts[1], scale: 100.0),
              let l = parsePercentOrNumber(parts[2], scale: 100.0)
        else { return nil }
        return hslToRgb(HslColor(h: h, s: s, l: l, alpha: a))
    }

    if let inner = unwrapFunction(text, prefixes: ["oklab"]) {
        var (parts, alphaPart) = splitParts(inner)
        var alphaVal: Double? = 1.0
        if let ap = alphaPart { alphaVal = parseAlpha(ap) }
        else if parts.count == 4 { alphaVal = parseAlpha(parts.removeLast()) }
        guard parts.count == 3, let a = alphaVal,
              let l = parsePercentOrNumber(parts[0], scale: 1.0),
              let okA = parsePercentOrNumber(parts[1], scale: 1.0),
              let okB = parsePercentOrNumber(parts[2], scale: 1.0)
        else { return nil }
        return oklabToRgb(OklabColor(l: l, a: okA, b: okB, alpha: a))
    }

    if let inner = unwrapFunction(text, prefixes: ["oklch"]) {
        var (parts, alphaPart) = splitParts(inner)
        var alphaVal: Double? = 1.0
        if let ap = alphaPart { alphaVal = parseAlpha(ap) }
        else if parts.count == 4 { alphaVal = parseAlpha(parts.removeLast()) }
        guard parts.count == 3, let a = alphaVal,
              let l = parsePercentOrNumber(parts[0], scale: 1.0),
              let c = parsePercentOrNumber(parts[1], scale: 1.0),
              let h = parseAngle(parts[2])
        else { return nil }
        return oklabToRgb(oklchToOklab(OklchColor(l: l, c: c, h: h, alpha: a)))
    }

    if let inner = unwrapFunction(text, prefixes: ["color"]) {
        var (parts, alphaPart) = splitParts(inner)
        guard !parts.isEmpty else { return nil }
        let space = parts.removeFirst().lowercased()
        var alphaVal: Double? = 1.0
        if let ap = alphaPart { alphaVal = parseAlpha(ap) }
        else if parts.count == 4 { alphaVal = parseAlpha(parts.removeLast()) }
        guard parts.count == 3, let a = alphaVal,
              let c0 = Double(parts[0]), let c1 = Double(parts[1]), let c2 = Double(parts[2])
        else { return nil }
        if space == "srgb" {
            return RgbaColor(r: c0, g: c1, b: c2, a: a)
        }
        if space == "display-p3" {
            let lin = displayP3ToLinearSrgb(RgbaColor(r: srgbToLinear(c0), g: srgbToLinear(c1), b: srgbToLinear(c2), a: a))
            return RgbaColor(r: linearToSrgb(lin.r), g: linearToSrgb(lin.g), b: linearToSrgb(lin.b), a: a)
        }
    }

    return nil
}

private func byteChannel(_ v: Double) -> Int {
    Int(clamp01(v) * 255.0 + 0.5)
}

private func trimDecimal(_ n: Double) -> String {
    let r = (n * 100.0).rounded() / 100.0
    if r == r.rounded() { return String(Int(r)) }
    return String(r)
}

public func formatHex(_ c: RgbaColor) -> String {
    let mapped = toSrgbGamut(c)
    let r = byteChannel(mapped.r)
    let g = byteChannel(mapped.g)
    let b = byteChannel(mapped.b)
    let a = byteChannel(mapped.a)
    if a == 255 {
        return String(format: "#%02x%02x%02x", r, g, b)
    }
    return String(format: "#%02x%02x%02x%02x", r, g, b, a)
}

public func formatColor(_ c: RgbaColor, format: ColorFormat) -> String {
    switch format {
    case .hex:
        return formatHex(c)
    case .rgb:
        let inGamut = toSrgbGamut(c)
        let r = byteChannel(inGamut.r), g = byteChannel(inGamut.g), b = byteChannel(inGamut.b)
        return c.a < 1.0 ? "rgb(\(r) \(g) \(b) / \(trimDecimal(c.a)))" : "rgb(\(r) \(g) \(b))"
    case .hsl:
        let hsl = rgbToHsl(toSrgbGamut(c))
        let h = trimDecimal(hsl.h), s = trimDecimal(hsl.s * 100.0), l = trimDecimal(hsl.l * 100.0)
        return c.a < 1.0 ? "hsl(\(h) \(s)% \(l)% / \(trimDecimal(c.a)))" : "hsl(\(h) \(s)% \(l)%)"
    case .oklch:
        let lch = oklabToOklch(rgbToOklab(c))
        let l = String(format: "%.2f", lch.l * 100.0)
        let ch = String(format: "%.4f", lch.c)
        let h = String(format: "%.2f", lch.h)
        return c.a < 1.0 ? "oklch(\(l)% \(ch) \(h) / \(trimDecimal(c.a)))" : "oklch(\(l)% \(ch) \(h))"
    case .oklab:
        let lab = rgbToOklab(c)
        let l = String(format: "%.2f", lab.l * 100.0)
        let a = String(format: "%.4f", lab.a)
        let b = String(format: "%.4f", lab.b)
        return c.a < 1.0 ? "oklab(\(l)% \(a) \(b) / \(trimDecimal(c.a)))" : "oklab(\(l)% \(a) \(b))"
    case .p3:
        let linP3 = linearSrgbToDisplayP3(RgbaColor(r: srgbToLinear(c.r), g: srgbToLinear(c.g), b: srgbToLinear(c.b), a: c.a))
        let r = String(format: "%.4f", linearToSrgb(linP3.r))
        let g = String(format: "%.4f", linearToSrgb(linP3.g))
        let b = String(format: "%.4f", linearToSrgb(linP3.b))
        return c.a < 1.0 ? "color(display-p3 \(r) \(g) \(b) / \(trimDecimal(c.a)))" : "color(display-p3 \(r) \(g) \(b))"
    }
}

public func normalizeColor(_ input: String?) -> String? {
    parseColor(input).map(formatHex)
}

// MARK: - WCAG 2 Contrast

private func compositeOver(_ fg: RgbaColor, _ bg: RgbaColor) -> RgbaColor {
    let a = fg.a + bg.a * (1.0 - fg.a)
    if a == 0 { return RgbaColor(r: 0, g: 0, b: 0, a: 0) }
    return RgbaColor(
        r: (fg.r * fg.a + bg.r * bg.a * (1.0 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1.0 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1.0 - fg.a)) / a,
        a: a
    )
}

public func relativeLuminance(_ c: RgbaColor) -> Double {
    0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b)
}

public func contrastRatio(_ foreground: RgbaColor, _ background: RgbaColor) -> Double {
    let white = RgbaColor(r: 1, g: 1, b: 1, a: 1)
    let bg = background.a < 1.0 ? compositeOver(background, white) : background
    let fg = foreground.a < 1.0 ? compositeOver(foreground, bg) : foreground
    let lum1 = relativeLuminance(fg)
    let lum2 = relativeLuminance(bg)
    return (max(lum1, lum2) + 0.05) / (min(lum1, lum2) + 0.05)
}

public func contrastLevel(_ ratio: Double, large: Bool = false) -> ContrastLevel {
    if large {
        if ratio >= 4.5 { return .aaa }
        if ratio >= 3.0 { return .aa }
        return .fail
    }
    if ratio >= 7.0 { return .aaa }
    if ratio >= 4.5 { return .aa }
    return .fail
}

public func readableTextColor(
    background: RgbaColor,
    candidates: [RgbaColor] = [RgbaColor(r: 0, g: 0, b: 0, a: 1), RgbaColor(r: 1, g: 1, b: 1, a: 1)]
) -> RgbaColor {
    var bestCandidate = candidates.first ?? RgbaColor(r: 0, g: 0, b: 0, a: 1)
    var bestRatio = -1.0
    for candidate in candidates {
        let ratio = contrastRatio(candidate, background)
        if ratio > bestRatio {
            bestRatio = ratio
            bestCandidate = candidate
        }
    }
    return bestCandidate
}
