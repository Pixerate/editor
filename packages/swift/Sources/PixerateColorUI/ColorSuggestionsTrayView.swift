import PixerateColor
import SwiftUI

/// Delayed harmonic colour and 3-stop palette suggestions derived in OKLCH around `baseHex`.
public struct ColorSuggestionsTrayView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme

    public var baseHex: String
    public var isVisible: Bool
    public var count: Int
    public var paletteCount: Int
    public var onSelectColor: (String) -> Void
    public var onAddStop: ((String) -> Void)?
    public var onSelectPalette: (([String]) -> Void)?

    public init(
        baseHex: String,
        isVisible: Bool,
        count: Int = 4,
        paletteCount: Int = 2,
        onSelectColor: @escaping (String) -> Void,
        onAddStop: ((String) -> Void)? = nil,
        onSelectPalette: (([String]) -> Void)? = nil
    ) {
        self.baseHex = baseHex
        self.isVisible = isVisible
        self.count = count
        self.paletteCount = paletteCount
        self.onSelectColor = onSelectColor
        self.onAddStop = onAddStop
        self.onSelectPalette = onSelectPalette
    }

    private var suggestions: ColorSuggestionsResult? {
        suggestColors(baseHex, count: count, paletteCount: paletteCount)
    }

    public var body: some View {
        if let result = suggestions {
            VStack(alignment: .leading, spacing: 7) {
                HStack {
                    Text("SUGGESTIONS")
                        .font(.system(size: 10, weight: .bold))
                        .tracking(0.55)
                        .foregroundStyle(.secondary)
                    Spacer()
                    if onAddStop != nil {
                        Text("+ adds to gradient")
                            .font(.system(size: 10, weight: .medium))
                            .foregroundStyle(.tertiary)
                    }
                }

                LazyVGrid(
                    columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: min(4, max(1, result.swatches.count))),
                    spacing: 6
                ) {
                    ForEach(Array(result.swatches.enumerated()), id: \.offset) { idx, sw in
                        ZStack(alignment: .topTrailing) {
                            Button {
                                onSelectColor(sw.hex)
                            } label: {
                                RoundedRectangle(cornerRadius: 9, style: .continuous)
                                    .fill(Color(pixerateCss: sw.hex))
                                    .frame(height: 30)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 9, style: .continuous)
                                            .strokeBorder(.white.opacity(0.22), lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                            .help("\(sw.name) · \(sw.label) (\(sw.hex.uppercased()))")
                            .accessibilityLabel("\(sw.label): \(sw.name)")

                            if let onAddStop {
                                Button {
                                    onAddStop(sw.hex)
                                } label: {
                                    Image(systemName: "plus")
                                        .font(.system(size: 8.5, weight: .bold))
                                        .foregroundStyle(.white)
                                        .frame(width: 15, height: 15)
                                        .background(Circle().fill(.black.opacity(0.62)))
                                        .overlay(Circle().strokeBorder(.white.opacity(0.45), lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                                .padding(3)
                                .accessibilityLabel("Add \(sw.name) as gradient stop")
                            }
                        }
                        .opacity(isVisible ? 1 : 0)
                        .offset(y: (isVisible || reduceMotion) ? 0 : 6)
                        .scaleEffect((isVisible || reduceMotion) ? 1 : 0.95)
                        .animation(
                            reduceMotion
                                ? .linear(duration: 0.16)
                                : .timingCurve(0.23, 1, 0.32, 1, duration: 0.22).delay(isVisible ? Double(idx) * 0.035 : 0),
                            value: isVisible
                        )
                    }
                }

                if let onSelectPalette, !result.palettes.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(result.palettes) { pal in
                            Button {
                                onSelectPalette(pal.colors)
                            } label: {
                                ZStack {
                                    LinearGradient(
                                        colors: pal.colors.map { Color(pixerateCss: $0) },
                                        startPoint: .leading,
                                        endPoint: .trailing
                                    )
                                    Text(pal.name)
                                        .font(.system(size: 9.5, weight: .semibold))
                                        .foregroundStyle(.white)
                                        .shadow(color: .black.opacity(0.7), radius: 2, y: 1)
                                }
                                .frame(height: 22)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .strokeBorder(.primary.opacity(0.14), lineWidth: 1)
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(.horizontal, 11)
            .padding(.vertical, 10)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(colorScheme == .dark ? Color(white: 0.09, opacity: 0.90) : Color(white: 0.98, opacity: 0.92))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(.primary.opacity(0.14), lineWidth: 1)
            )
            .shadow(color: .black.opacity(0.28), radius: 16, y: 8)
            .opacity(isVisible ? 1 : 0)
            .offset(y: (isVisible || reduceMotion) ? 0 : -6)
            .scaleEffect((isVisible || reduceMotion) ? 1 : 0.96, anchor: .top)
            .allowsHitTesting(isVisible)
            .animation(
                reduceMotion
                    ? .linear(duration: 0.16)
                    : .timingCurve(0.23, 1, 0.32, 1, duration: isVisible ? 0.22 : 0.15),
                value: isVisible
            )
        }
    }
}

#Preview("Suggestions Tray") {
    @Previewable @State var visible = true
    @Previewable @State var hex = "#6a0dad"
    VStack(spacing: 12) {
        Toggle("Visible", isOn: $visible)
        ColorSuggestionsTrayView(
            baseHex: hex,
            isVisible: visible,
            onSelectColor: { hex = $0 },
            onAddStop: { _ in },
            onSelectPalette: { _ in }
        )
        .frame(width: 280)
    }
    .padding()
}
