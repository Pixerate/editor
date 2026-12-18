import Foundation

public enum ColorNameDictionary: String, CaseIterable, Sendable, Codable {
    case studio
    case css
}

public struct NamedColorResult: Equatable, Hashable, Sendable, Codable {
    public var name: String
    public var baseName: String
    public var hex: String
    public var matchedHex: String
    public var deltaE: Double
    public var dictionary: ColorNameDictionary

    public init(
        name: String,
        baseName: String,
        hex: String,
        matchedHex: String,
        deltaE: Double,
        dictionary: ColorNameDictionary
    ) {
        self.name = name
        self.baseName = baseName
        self.hex = hex
        self.matchedHex = matchedHex
        self.deltaE = deltaE
        self.dictionary = dictionary
    }
}

public let studioColorNames: [(name: String, hex: String)] = [
    ("Obsidian", "#09090b"), ("Charcoal", "#27272a"), ("Graphite", "#3f3f46"),
    ("Slate", "#64748b"), ("Pewter", "#94a3b8"), ("Silver", "#cbd5e1"),
    ("Ash", "#d4d4d8"), ("Warm Grey", "#a8a29e"), ("Cream", "#f5f3ee"),
    ("Ivory", "#fffff0"), ("Snow", "#ffffff"),
    ("Alizarin", "#be123c"), ("Crimson", "#dc2626"), ("Scarlet", "#ef4444"),
    ("Vermilion", "#ea580c"), ("Tangerine", "#f97316"), ("Terracotta", "#e07a5f"),
    ("Coral", "#fb7185"), ("Salmon", "#fca5a5"), ("Peach", "#fdba74"),
    ("Rust", "#b45309"), ("Burnt Sienna", "#9a3412"), ("Raw Umber", "#78350f"),
    ("Mahogany", "#7f1d1d"), ("Chestnut", "#92400e"), ("Sand", "#e7d7c1"),
    ("Taupe", "#a89984"),
    ("Ochre", "#ca8a04"), ("Amber", "#f59e0b"), ("Marigold", "#fbbf24"),
    ("Gold", "#eab308"), ("Cadmium Yellow", "#facc15"), ("Lemon", "#fef08a"),
    ("Chartreuse", "#a3e635"), ("Lime", "#84cc16"), ("Olive", "#65a30d"),
    ("Moss", "#4d7c0f"), ("Sage", "#84a98c"), ("Emerald", "#10b981"),
    ("Viridian", "#15803d"), ("Forest", "#166534"), ("Pine", "#14532d"),
    ("Mint", "#6ee7b7"), ("Seafoam", "#99f6e4"),
    ("Teal", "#0d9488"), ("Turquoise", "#14b8a6"), ("Cyan", "#06b6d4"),
    ("Sky", "#38bdf8"), ("Cerulean", "#0284c7"), ("Azure", "#0ea5e9"),
    ("Cobalt", "#2563eb"), ("Ultramarine", "#1d4ed8"), ("Cornflower", "#60a5fa"),
    ("Steel Blue", "#475569"), ("Periwinkle", "#818cf8"), ("Indigo", "#312e81"),
    ("Navy", "#1e3a8a"), ("Midnight", "#0f172a"),
    ("Lavender", "#c4b5fd"), ("Lilac", "#d8b4fe"), ("Violet", "#7c3aed"),
    ("Royal Violet", "#6a0dad"), ("Amethyst", "#9333ea"), ("Plum", "#581c87"),
    ("Orchid", "#a855f7"), ("Magenta", "#e12afb"), ("Fuchsia", "#d946ef"),
    ("Rose", "#f43f5e"), ("Blush", "#fbcfe8"), ("Berry", "#9d174d"),
    ("Burgundy", "#881337"), ("Wine", "#4c0519")
]

private struct CompiledColorAnchor {
    let name: String
    let hex: String
    let lab: OklabColor
}

private let compiledStudioAnchors: [CompiledColorAnchor] = studioColorNames.compactMap { entry in
    guard let rgb = parseColor(entry.hex) else { return nil }
    return CompiledColorAnchor(name: entry.name, hex: formatHex(rgb), lab: rgbToOklab(rgb))
}

private let compiledCssAnchors: [CompiledColorAnchor] = cssNamedColors
    .sorted { $0.key < $1.key }
    .compactMap { key, value in
        guard key != "transparent", !key.contains("grey"), let rgb = parseColor(value) else { return nil }
        return CompiledColorAnchor(name: key, hex: formatHex(rgb), lab: rgbToOklab(rgb))
    }

private let qualifierPrefixes = ["pale", "light", "dark", "deep", "muted", "soft", "vivid", "medium"]

private func hasQualifierPrefix(_ name: String) -> Bool {
    let lower = name.lowercased()
    return qualifierPrefixes.contains { prefix in
        lower == prefix || lower.hasPrefix(prefix + " ") || lower.hasPrefix(prefix)
    }
}

public func nameColor(
    _ input: String?,
    dictionary: ColorNameDictionary = .studio,
    qualifiers: Bool = true
) -> NamedColorResult? {
    guard let parsed = parseColor(input) else { return nil }
    let mapped = toSrgbGamut(RgbaColor(r: parsed.r, g: parsed.g, b: parsed.b, a: 1))
    let hex = formatHex(mapped)
    let lab = rgbToOklab(mapped)
    let lch = oklabToOklch(lab)
    let anchors = dictionary == .css ? compiledCssAnchors : compiledStudioAnchors

    var best = anchors[0]
    var bestDist = Double.infinity
    for anchor in anchors {
        let d = sqrt(
            pow(lab.l - anchor.lab.l, 2) +
            pow((lab.a - anchor.lab.a) * 1.15, 2) +
            pow((lab.b - anchor.lab.b) * 1.15, 2)
        )
        if d < bestDist {
            bestDist = d
            best = anchor
        }
    }

    let matchedRgba = parseColor(best.hex) ?? mapped
    let exactDeltaE = (deltaEOK(mapped, matchedRgba) * 10000.0).rounded() / 10000.0

    var finalName = best.name
    if qualifiers && lch.c >= 0.025 && exactDeltaE >= 0.065 && !hasQualifierPrefix(best.name) {
        if lch.l > 0.85 { finalName = "Pale \(best.name)" }
        else if lch.l > 0.74 { finalName = "Light \(best.name)" }
        else if lch.l < 0.25 { finalName = "Dark \(best.name)" }
        else if lch.l < 0.36 { finalName = "Deep \(best.name)" }
        else if lch.c < 0.075 { finalName = "Muted \(best.name)" }
        else if lch.c > 0.22 && lch.l > 0.42 && lch.l < 0.78 { finalName = "Vivid \(best.name)" }
    }

    return NamedColorResult(
        name: finalName,
        baseName: best.name,
        hex: hex,
        matchedHex: best.hex,
        deltaE: exactDeltaE,
        dictionary: dictionary
    )
}
