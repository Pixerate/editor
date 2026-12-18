import PixerateColor
import SwiftUI

/// Composable Luminous Orb colour & optional gradient fill editor with optional alpha slider,
/// optional colour-matched release pulse, and delayed interruptible OKLCH suggestions.
public struct LuminousFillEditorView: View {
    @Binding public var stops: [ColorGradientStop]
    @Binding public var selectedStopId: String
    @Binding public var space: GradientInterpolationSpace

    public var allowGradient: Bool
    public var showAlpha: Bool
    public var showSuggestions: Bool
    public var suggestionDelay: Duration
    public var pulseEffect: Bool
    public var compact: Bool
    public var onReleasePulse: ((String) -> Void)?
    public var onEyedropper: (() -> Void)?
    public var isEyedropperActive: Bool
    public var onCommit: (([ColorGradientStop]) -> Void)?

    @State private var isDragging = false
    @State private var suggestionsVisible = false
    @State private var suggestionTask: Task<Void, Never>?

    public init(
        stops: Binding<[ColorGradientStop]>,
        selectedStopId: Binding<String>,
        space: Binding<GradientInterpolationSpace>,
        allowGradient: Bool = true,
        showAlpha: Bool = false,
        showSuggestions: Bool = true,
        suggestionDelay: Duration = .milliseconds(1500),
        pulseEffect: Bool = true,
        compact: Bool = false,
        onReleasePulse: ((String) -> Void)? = nil,
        onEyedropper: (() -> Void)? = nil,
        isEyedropperActive: Bool = false,
        onCommit: (([ColorGradientStop]) -> Void)? = nil
    ) {
        self._stops = stops
        self._selectedStopId = selectedStopId
        self._space = space
        self.allowGradient = allowGradient
        self.showAlpha = showAlpha
        self.showSuggestions = showSuggestions
        self.suggestionDelay = suggestionDelay
        self.pulseEffect = pulseEffect
        self.compact = compact
        self.onReleasePulse = onReleasePulse
        self.onEyedropper = onEyedropper
        self.isEyedropperActive = isEyedropperActive
        self.onCommit = onCommit
    }

    private var activeId: String {
        if stops.contains(where: { $0.id == selectedStopId }) { return selectedStopId }
        return stops.first?.id ?? "s1"
    }

    private var activeHexBinding: Binding<String> {
        Binding(
            get: {
                stops.first(where: { $0.id == activeId })?.color ?? stops.first?.color ?? "#6a0dad"
            },
            set: { nextHex in
                let targetId = activeId
                stops = stops.map { s in
                    guard s.id == targetId else { return s }
                    var copy = s
                    copy.color = nextHex
                    return copy
                }
            }
        )
    }

    public var body: some View {
        VStack(spacing: 9) {
            LuminousColorOrbView(
                hex: activeHexBinding,
                showAlpha: showAlpha,
                compact: compact,
                pulseEffect: pulseEffect,
                onReleasePulse: onReleasePulse,
                onEyedropper: onEyedropper,
                isEyedropperActive: isEyedropperActive,
                onDragStateChanged: { dragging in
                    isDragging = dragging
                    if dragging {
                        hideSuggestionsNow()
                    } else {
                        scheduleSuggestions()
                    }
                },
                onCommit: { _ in onCommit?(stops) }
            )

            if allowGradient {
                GradientStopBarView(
                    stops: $stops,
                    selectedStopId: $selectedStopId,
                    space: $space,
                    onGestureStart: {
                        isDragging = true
                        hideSuggestionsNow()
                    },
                    onGestureEnd: {
                        isDragging = false
                        scheduleSuggestions()
                        onCommit?(stops)
                    }
                )
            }

            if showSuggestions {
                ColorSuggestionsTrayView(
                    baseHex: activeHexBinding.wrappedValue,
                    isVisible: suggestionsVisible && !isDragging,
                    onSelectColor: { hex in
                        activeHexBinding.wrappedValue = hex
                        onReleasePulse?(hex)
                        onCommit?(stops)
                    },
                    onAddStop: allowGradient ? { hex in
                        addStop(hex: hex)
                        onReleasePulse?(hex)
                        onCommit?(stops)
                    } : nil,
                    onSelectPalette: allowGradient ? { colors in
                        applyPalette(colors)
                        if let first = colors.first { onReleasePulse?(first) }
                        onCommit?(stops)
                    } : nil
                )
            }
        }
        .onAppear { scheduleSuggestions() }
        .onDisappear { hideSuggestionsNow() }
    }

    private func hideSuggestionsNow() {
        suggestionTask?.cancel()
        suggestionTask = nil
        suggestionsVisible = false
    }

    private func scheduleSuggestions() {
        guard showSuggestions else {
            hideSuggestionsNow()
            return
        }
        suggestionTask?.cancel()
        suggestionTask = Task {
            try? await Task.sleep(for: suggestionDelay)
            guard !Task.isCancelled, !isDragging else { return }
            suggestionsVisible = true
        }
    }

    private func addStop(hex: String) {
        guard stops.count < 12 else { return }
        let newId = "s\(UUID().uuidString.prefix(6))"
        if stops.count == 1, let first = stops.first {
            var f = first; f.offset = 0
            stops = [f, ColorGradientStop(id: newId, offset: 1, color: hex)]
        } else {
            stops.append(ColorGradientStop(id: newId, offset: 0.5, color: hex))
            stops.sort { $0.offset < $1.offset }
        }
        selectedStopId = newId
    }

    private func applyPalette(_ colors: [String]) {
        guard colors.count >= 2 else { return }
        let next = colors.enumerated().map { idx, color in
            ColorGradientStop(
                id: "s\(UUID().uuidString.prefix(6))",
                offset: (Double(idx) / Double(colors.count - 1) * 1000.0).rounded() / 1000.0,
                color: color
            )
        }
        stops = next
        if let first = next.first { selectedStopId = first.id }
    }
}

#Preview("Luminous Fill Editor") {
    @Previewable @State var stops = [ColorGradientStop(id: "s1", offset: 0, color: "#6a0dad")]
    @Previewable @State var selectedId = "s1"
    @Previewable @State var space: GradientInterpolationSpace = .pigment
    LuminousFillEditorView(stops: $stops, selectedStopId: $selectedId, space: $space, showAlpha: true)
        .padding()
        .frame(width: 290)
}
