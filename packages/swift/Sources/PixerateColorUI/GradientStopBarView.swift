import PixerateColor
import SwiftUI

/// Standalone inline gradient stop bar. Renders a compact Solid bar (`+ Gradient`) when `stops.count == 1`,
/// morphing in-place into a live multi-stop canvas ramp with draggable beads when `stops.count >= 2`.
public struct GradientStopBarView: View {
    @Binding public var stops: [ColorGradientStop]
    @Binding public var selectedStopId: String
    @Binding public var space: GradientInterpolationSpace

    public var availableSpaces: [GradientInterpolationSpace]
    public var showInterpolation: Bool
    public var showReverse: Bool
    public var allowCollapseToSingle: Bool
    public var onGestureStart: (() -> Void)?
    public var onGestureEnd: (() -> Void)?

    public init(
        stops: Binding<[ColorGradientStop]>,
        selectedStopId: Binding<String>,
        space: Binding<GradientInterpolationSpace>,
        availableSpaces: [GradientInterpolationSpace] = [.pigment, .oklab, .srgb],
        showInterpolation: Bool = true,
        showReverse: Bool = true,
        allowCollapseToSingle: Bool = true,
        onGestureStart: (() -> Void)? = nil,
        onGestureEnd: (() -> Void)? = nil
    ) {
        self._stops = stops
        self._selectedStopId = selectedStopId
        self._space = space
        self.availableSpaces = availableSpaces
        self.showInterpolation = showInterpolation
        self.showReverse = showReverse
        self.allowCollapseToSingle = allowCollapseToSingle
        self.onGestureStart = onGestureStart
        self.onGestureEnd = onGestureEnd
    }

    private var sortedStops: [ColorGradientStop] {
        stops.sorted { $0.offset < $1.offset }
    }

    private var activeId: String {
        if stops.contains(where: { $0.id == selectedStopId }) { return selectedStopId }
        return sortedStops.first?.id ?? ""
    }

    public var body: some View {
        if sortedStops.count < 2 && allowCollapseToSingle {
            solidMorphStrip
        } else {
            gradientRampControls
        }
    }

    private var solidMorphStrip: some View {
        let baseHex = sortedStops.first?.color ?? "#6a0dad"
        return HStack(spacing: 8) {
            HStack(spacing: 7) {
                Circle()
                    .fill(Color(pixerateCss: baseHex))
                    .frame(width: 14, height: 14)
                    .overlay(Circle().strokeBorder(.white, lineWidth: 2))
                    .shadow(color: .black.opacity(0.4), radius: 2, y: 1)
                Text("Solid colour")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button("+ Gradient") {
                branchToGradient()
            }
            .font(.system(size: 11, weight: .medium))
            .padding(.horizontal, 9)
            .frame(height: 22)
            .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.primary.opacity(0.09)))
            .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
            .buttonStyle(.plain)
        }
        .padding(.leading, 8)
        .padding(.trailing, 4)
        .frame(height: 30)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(.primary.opacity(0.07)))
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
    }

    private var gradientRampControls: some View {
        let canRemove = sortedStops.count > (allowCollapseToSingle ? 1 : 2)
        return VStack(spacing: 6) {
            GeometryReader { geo in
                let width = max(1, geo.size.width)
                ZStack(alignment: .leading) {
                    Canvas { ctx, size in
                        let samples = max(24, Int(size.width / 2))
                        var prevX: CGFloat = 0
                        for i in 1...samples {
                            let t = Double(i) / Double(samples)
                            let nextX = CGFloat(t) * size.width
                            let c = sampleGradientStops(sortedStops, at: t - 0.5 / Double(samples), space: space)
                            ctx.fill(
                                Path(CGRect(x: prevX, y: 0, width: max(1.5, nextX - prevX + 0.5), height: size.height)),
                                with: .color(Color(pixerateRgba: c))
                            )
                            prevX = nextX
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
                    .contentShape(Rectangle())
                    .onTapGesture { loc in
                        guard stops.count < 12 else { return }
                        let offset = min(1, max(0, Double(loc.x / width)))
                        let sampled = sampleGradientStops(sortedStops, at: offset, space: space)
                        let newId = "s\(UUID().uuidString.prefix(6))"
                        var next = stops
                        next.append(ColorGradientStop(id: newId, offset: (offset * 100).rounded() / 100, color: formatHex(sampled)))
                        stops = next.sorted { $0.offset < $1.offset }
                        selectedStopId = newId
                    }

                    ForEach(sortedStops) { stop in
                        let isSelected = stop.id == activeId
                        Circle()
                            .fill(Color(pixerateCss: stop.color))
                            .frame(width: 18, height: 18)
                            .overlay(Circle().strokeBorder(.white, lineWidth: 2.5))
                            .overlay {
                                if isSelected {
                                    Circle().stroke(Color.accentColor, lineWidth: 2.5).padding(-2)
                                }
                            }
                            .shadow(color: .black.opacity(0.45), radius: 3, y: 1)
                            .scaleEffect(isSelected ? 1.18 : 1.0)
                            .position(x: min(width - 9, max(9, CGFloat(stop.offset) * width)), y: 15)
                            .gesture(
                                DragGesture(minimumDistance: 0)
                                    .onChanged { value in
                                        selectedStopId = stop.id
                                        onGestureStart?()
                                        let minCount = allowCollapseToSingle ? 1 : 2
                                        if abs(value.translation.height) > 26 && stops.count > minCount {
                                            stops = stops.filter { $0.id != stop.id }
                                            if let first = stops.first { selectedStopId = first.id }
                                            onGestureEnd?()
                                            return
                                        }
                                        let nextOff = min(1, max(0, (Double(value.location.x) / Double(width) * 100.0).rounded() / 100.0))
                                        stops = stops
                                            .map { s in
                                                guard s.id == stop.id else { return s }
                                                var copy = s; copy.offset = nextOff; return copy
                                            }
                                            .sorted { $0.offset < $1.offset }
                                    }
                                    .onEnded { _ in
                                        onGestureEnd?()
                                    }
                            )
                    }
                }
            }
            .frame(height: 30)

            if showInterpolation || showReverse || canRemove {
                HStack(spacing: 5) {
                    if showInterpolation {
                        HStack(spacing: 2) {
                            ForEach(availableSpaces, id: \.self) { sp in
                                let active = sp == space
                                let lbl = sp == .pigment ? "Pigment" : (sp == .oklab ? "OKLab" : (sp == .oklch ? "OKLCH" : "sRGB"))
                                Button(lbl) { space = sp }
                                    .font(.system(size: 10.5, weight: active ? .semibold : .medium))
                                    .foregroundStyle(active ? .primary : .secondary)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 3)
                                    .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(active ? Color.primary.opacity(0.14) : Color.clear))
                                    .buttonStyle(.plain)
                            }
                        }
                        .padding(2)
                        .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(.primary.opacity(0.07)))
                        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
                    }

                    Spacer()

                    if showReverse {
                        Button {
                            stops = stops
                                .map { s in var copy = s; copy.offset = ((1.0 - s.offset) * 100.0).rounded() / 100.0; return copy }
                                .sorted { $0.offset < $1.offset }
                        } label: {
                            Image(systemName: "arrow.left.arrow.right")
                                .font(.system(size: 11, weight: .medium))
                                .frame(width: 24, height: 24)
                                .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.primary.opacity(0.07)))
                                .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Reverse gradient")
                    }

                    if canRemove {
                        Button("× Stop") {
                            stops = stops.filter { $0.id != activeId }
                            if let first = stops.first { selectedStopId = first.id }
                        }
                        .font(.system(size: 10.5, weight: .medium))
                        .padding(.horizontal, 7)
                        .frame(height: 24)
                        .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.primary.opacity(0.07)))
                        .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous).strokeBorder(.primary.opacity(0.14), lineWidth: 1))
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func branchToGradient() {
        guard let first = sortedStops.first else { return }
        let companion = mixColors(first.color, to: "#ffffff", t: 0.35, space: .oklab) ?? "#ffffff"
        let newId = "s\(UUID().uuidString.prefix(6))"
        var f = first
        f.offset = 0
        stops = [f, ColorGradientStop(id: newId, offset: 1, color: companion)]
        selectedStopId = newId
    }
}

#Preview("Gradient Stop Bar") {
    @Previewable @State var stops = [
        ColorGradientStop(id: "s1", offset: 0, color: "#1d4ed8"),
        ColorGradientStop(id: "s2", offset: 1, color: "#facc15")
    ]
    @Previewable @State var selectedId = "s1"
    @Previewable @State var space: GradientInterpolationSpace = .pigment
    GradientStopBarView(stops: $stops, selectedStopId: $selectedId, space: $space)
        .padding()
        .frame(width: 290)
}
