import Foundation

public func suggestAccessibleForeground(
    foreground: RgbaColor,
    background: RgbaColor,
    large: Bool = false
) -> String? {
    let lch = oklabToOklch(rgbToOklab(foreground))
    let asHex: (Double) -> RgbaColor = { l in
        let hex = formatHex(toSrgbGamut(oklabToRgb(oklchToOklab(OklchColor(l: l, c: lch.c, h: lch.h, alpha: 1)))))
        return parseColor(hex)!
    }

    var d = 0.01
    while d <= 1.0001 {
        let downCand = asHex(max(0, lch.l - d))
        let upCand = asHex(min(1, lch.l + d))
        let downRatio = contrastRatio(downCand, background)
        let upRatio = contrastRatio(upCand, background)
        let downPass = contrastLevel(downRatio, large: large) != .fail
        let upPass = contrastLevel(upRatio, large: large) != .fail
        if downPass && upPass { return formatHex(downRatio >= upRatio ? downCand : upCand) }
        if downPass { return formatHex(downCand) }
        if upPass { return formatHex(upCand) }
        d += 0.01
    }
    return nil
}

public enum ColorSuggestionRole: String, CaseIterable, Sendable, Codable {
    case tint
    case warm
    case analogous
    case complement
    case shade
    case triadA = "triad-a"
    case triadB = "triad-b"
    case splitComplement = "split-complement"
}

public struct ColorSuggestion: Equatable, Hashable, Sendable, Codable {
    public var hex: String
    public var name: String
    public var role: ColorSuggestionRole
    public var label: String

    public init(hex: String, name: String, role: ColorSuggestionRole, label: String) {
        self.hex = hex
        self.name = name
        self.role = role
        self.label = label
    }
}

public struct ColorPaletteSuggestion: Identifiable, Equatable, Hashable, Sendable, Codable {
    public var id: String
    public var name: String
    public var colors: [String]

    public init(id: String, name: String, colors: [String]) {
        self.id = id
        self.name = name
        self.colors = colors
    }
}

public struct ColorSuggestionsResult: Equatable, Hashable, Sendable, Codable {
    public var baseHex: String
    public var baseName: String
    public var swatches: [ColorSuggestion]
    public var palettes: [ColorPaletteSuggestion]

    public init(
        baseHex: String,
        baseName: String,
        swatches: [ColorSuggestion],
        palettes: [ColorPaletteSuggestion]
    ) {
        self.baseHex = baseHex
        self.baseName = baseName
        self.swatches = swatches
        self.palettes = palettes
    }
}

private func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
    min(hi, max(lo, v))
}

private func mod360(_ v: Double) -> Double {
    ((v.truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)
}

public func suggestColors(
    _ input: String?,
    count: Int = 4,
    paletteCount: Int = 2,
    wheel: ColorWheel = .rgb
) -> ColorSuggestionsResult? {
    guard let parsed = parseColor(input) else { return nil }
    let maxSwatches = max(1, min(8, count))
    let maxPalettes = max(0, min(4, paletteCount))

    let baseRgb = toSrgbGamut(RgbaColor(r: parsed.r, g: parsed.g, b: parsed.b, a: 1))
    let baseHex = formatHex(baseRgb)
    let baseName = nameColor(baseHex)?.name ?? baseHex
    let lch = oklabToOklch(rgbToOklab(baseRgb))

    let seedHue = lch.c < 0.02 ? 255.0 : lch.h
    let baseAngle = hueToWheel(seedHue, wheel: wheel)
    let safeC = max(0.08, lch.c)

    let makeHex: (Double, Double, Double) -> String = { dl, cScale, dAngle in
        let targetHue = wheelToHue(mod360(baseAngle + dAngle), wheel: wheel)
        let targetL = clamp(lch.l + dl, 0.16, 0.94)
        let targetC = clamp(safeC * cScale, 0.02, 0.30)
        return formatHex(toSrgbGamut(oklabToRgb(oklchToOklab(OklchColor(l: targetL, c: targetC, h: targetHue, alpha: 1)))))
    }

    let specs: [(role: ColorSuggestionRole, label: String, hex: String)] = [
        (.tint, "Luminous Tint", makeHex(lch.l > 0.72 ? -0.22 : 0.24, 0.72, -10)),
        (.warm, "Warm Companion", makeHex(0.06, 1.04, -42)),
        (.analogous, "Analogous Shift", makeHex(0.03, 1.0, 34)),
        (.complement, "Complement", makeHex(-0.02, 0.96, 174)),
        (.shade, "Deep Shade", makeHex(lch.l < 0.34 ? 0.20 : -0.24, 0.85, 14)),
        (.triadA, "Triadic Lift", makeHex(0.04, 0.92, 120)),
        (.triadB, "Triadic Counter", makeHex(0.02, 0.92, -120)),
        (.splitComplement, "Split Complement", makeHex(0.05, 0.94, 150))
    ]

    var swatches: [ColorSuggestion] = []
    var acceptedRgb: [RgbaColor] = [baseRgb]

    for spec in specs {
        if swatches.count >= maxSwatches { break }
        guard let candRgb = parseColor(spec.hex) else { continue }
        if acceptedRgb.contains(where: { deltaEOK($0, candRgb) < 0.04 }) { continue }
        acceptedRgb.append(candRgb)
        swatches.append(ColorSuggestion(
            hex: spec.hex,
            name: nameColor(spec.hex)?.name ?? spec.hex,
            role: spec.role,
            label: spec.label
        ))
    }

    for fallbackL in [0.86, 0.64, 0.42, 0.22] {
        if swatches.count >= maxSwatches { break }
        let hex = formatHex(toSrgbGamut(oklabToRgb(oklchToOklab(OklchColor(l: fallbackL, c: clamp(safeC, 0.08, 0.22), h: seedHue, alpha: 1)))))
        if hex == baseHex || swatches.contains(where: { $0.hex == hex }) { continue }
        swatches.append(ColorSuggestion(
            hex: hex,
            name: nameColor(hex)?.name ?? hex,
            role: fallbackL > lch.l ? .tint : .shade,
            label: fallbackL > lch.l ? "Luminous Tint" : "Deep Shade"
        ))
    }

    let tintHex = makeHex(lch.l > 0.72 ? -0.20 : 0.22, 0.74, 18)
    let deepAnalogHex = makeHex(lch.l < 0.30 ? 0.16 : -0.14, 0.95, -36)
    let midBridgeHex = makeHex(0.10, 0.80, 82)
    let compHex = makeHex(-0.02, 0.96, 174)

    let allPalettes = [
        ColorPaletteSuggestion(id: "analogous-melt", name: "Analogous Melt", colors: [deepAnalogHex, baseHex, tintHex]),
        ColorPaletteSuggestion(id: "complement-glow", name: "Complement Glow", colors: [baseHex, midBridgeHex, compHex]),
        ColorPaletteSuggestion(id: "tonal-ladder", name: "Tonal Ladder", colors: [makeHex(-0.22, 0.85, 8), baseHex, makeHex(0.24, 0.68, -8)]),
        ColorPaletteSuggestion(id: "warm-triad", name: "Warm Triad", colors: [makeHex(0.05, 1.0, -42), baseHex, makeHex(0.04, 0.94, 118)])
    ]

    return ColorSuggestionsResult(
        baseHex: baseHex,
        baseName: baseName,
        swatches: swatches,
        palettes: Array(allPalettes.prefix(maxPalettes))
    )
}
