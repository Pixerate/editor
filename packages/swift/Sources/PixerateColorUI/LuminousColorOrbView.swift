import PixerateColor
import SwiftUI

private struct OrbReleasePulse: Identifiable {
    let id = UUID()
    let start: Date
    let color: String
}

/// Circular HSV Luminous Orb with upper colour-crown feedback, bottom hue arc, header colour name + hex pill,
/// optional alpha/opacity slider, and optional colour-matched release shockwave pulse.
public struct LuminousColorOrbView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme

    @Binding public var hex: String
    public var showAlpha: Bool
    public var showHeader: Bool
    public var showName: Bool
    public var compact: Bool
    public var pulseEffect: Bool
    public var onReleasePulse: ((String) -> Void)?
    public var onEyedropper: (() -> Void)?
    public var isEyedropperActive: Bool
    public var onDragStateChanged: ((Bool) -> Void)?
    public var onCommit: ((String) -> Void)?

    @State private var pickerState = ColorPickerState()
    @State private var isDragging = false
    @State private var hexDraft = "#6A0DAD"
    @State private var isEditingHex = false
    @State private var pulses: [OrbReleasePulse] = []

    public init(
        hex: Binding<String>,
        showAlpha: Bool = false,
        showHeader: Bool = true,
        showName: Bool = true,
        compact: Bool = false,
        pulseEffect: Bool = true,
        onReleasePulse: ((String) -> Void)? = nil,
        onEyedropper: (() -> Void)? = nil,
        isEyedropperActive: Bool = false,
        onDragStateChanged: ((Bool) -> Void)? = nil,
        onCommit: ((String) -> Void)? = nil
    ) {
        self._hex = hex
        self.showAlpha = showAlpha
        self.showHeader = showHeader
        self.showName = showName
        self.compact = compact
        self.pulseEffect = pulseEffect
        self.onReleasePulse = onReleasePulse
        self.onEyedropper = onEyedropper
        self.isEyedropperActive = isEyedropperActive
        self.onDragStateChanged = onDragStateChanged
        self.onCommit = onCommit
    }

    private var orbStageSize: CGFloat { compact ? 192 : 204 }
    private var discSize: CGFloat { compact ? 144 : 154 }
    private var arcRadius: CGFloat { compact ? 84 : 90 }

    private var currentSolidHex: String {
        var opaque = pickerState
        opaque.alpha = 1
        return opaque.toHex(forceAlpha: false)
    }

    private var pureHueHex: String {
        formatHex(hsvToRgb(HsvColor(h: pickerState.h, s: 1, v: 1, alpha: 1)))
    }

    private var colorName: String {
        nameColor(currentSolidHex)?.name ?? ""
    }

    public var body: some View {
        VStack(spacing: compact ? 8 : 10) {
            if showHeader {
                headerRow
            }
            orbStage
            if showAlpha {
                alphaRow
            }
        }
        .onAppear {
            syncFromExternal(hex)
        }
        .onChange(of: hex) { _, next in
            if !isDragging {
                syncFromExternal(next)
            }
        }
    }

    private var headerRow: some View {
        HStack(spacing: 6) {
            HStack(spacing: 6) {
                Circle()
                    .fill(Color(pixerateCss: hex))
                    .frame(width: 18, height: 18)
                    .overlay(Circle().strokeBorder(.white.opacity(0.55), lineWidth: 1.5))

                if showName {
                    Text(colorName)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }

                Spacer(minLength: 4)

                TextField("#6A0DAD", text: $hexDraft, onEditingChanged: { editing in
                    isEditingHex = editing
                    if !editing { commitHexDraft() }
                })
                .font(.system(size: 11, weight: .semibold, design: .monospaced))
                .multilineTextAlignment(.trailing)
                .textFieldStyle(.plain)
                .frame(width: 66)
                .onSubmit { commitHexDraft() }
            }
            .padding(.leading, 5)
            .padding(.trailing, 8)
            .frame(height: 28)
            .background(Capsule().fill(.primary.opacity(0.07)))
            .overlay(Capsule().strokeBorder(.primary.opacity(0.14), lineWidth: 1))

            if let onEyedropper {
                Button(action: onEyedropper) {
                    Image(systemName: "eyedropper")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(isEyedropperActive ? .white : .primary)
                        .frame(width: 28, height: 28)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(isEyedropperActive ? Color.accentColor : Color.primary.opacity(0.07))
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .strokeBorder(.primary.opacity(0.14), lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Sample colour from canvas")
            }
        }
    }

    private var orbStage: some View {
        let solidColor = Color(pixerateCss: currentSolidHex)
        let pureColor = Color(pixerateCss: pureHueHex)

        return ZStack {
            if pulseEffect && !pulses.isEmpty && !reduceMotion {
                TimelineView(.animation(minimumInterval: 1.0 / 60.0)) { timeline in
                    Canvas { ctx, size in
                        let now = timeline.date
                        let mid = CGPoint(x: size.width / 2, y: size.height / 2)
                        let baseR = discSize / 2 + 12
                        for pulse in pulses {
                            let elapsed = now.timeIntervalSince(pulse.start)
                            guard elapsed >= 0, elapsed < 0.52 else { continue }
                            let u = elapsed / 0.52
                            let ease = 1.0 - pow(1.0 - u, 3.0)
                            let c = Color(pixerateCss: pulse.color)
                            let r = baseR + ease * 24.0
                            let rect = CGRect(x: mid.x - r, y: mid.y - r, width: r * 2, height: r * 2)
                            ctx.stroke(Path(ellipseIn: rect), with: .color(c.opacity((1.0 - u) * 0.78)), lineWidth: 4.5 * (1.0 - u * 0.7))

                            let echoU = max(0, (u - 0.08) / 0.92)
                            if echoU > 0 {
                                let echoEase = 1.0 - pow(1.0 - echoU, 3.0)
                                let er = baseR + 4.0 + echoEase * 30.0
                                let eRect = CGRect(x: mid.x - er, y: mid.y - er, width: er * 2, height: er * 2)
                                ctx.stroke(Path(ellipseIn: eRect), with: .color(c.opacity((1.0 - echoU) * 0.36)), lineWidth: 2.0)
                            }
                        }
                    }
                }
                .frame(width: orbStageSize + 48, height: orbStageSize + 48)
                .allowsHitTesting(false)
            }

            // 2D SV Disc
            ZStack {
                LinearGradient(colors: [.white, pureColor], startPoint: .leading, endPoint: .trailing)
                LinearGradient(colors: [.clear, .black.opacity(0.92)], startPoint: .top, endPoint: .bottom)
                RadialGradient(colors: [.white.opacity(0.38), .clear], center: UnitPoint(x: 0.34, y: 0.26), startRadius: 2, endRadius: discSize * 0.55)
            }
            .frame(width: discSize, height: discSize)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(.white.opacity(0.20), lineWidth: 1.5))
            .shadow(color: .black.opacity(0.34), radius: 14, y: 8)
            .overlay {
                let px = min(0.88, max(0.12, pickerState.s * 0.76 + 0.12)) - 0.5
                let py = min(0.86, max(0.14, (1.0 - pickerState.v) * 0.72 + 0.14)) - 0.5
                Circle()
                    .fill(solidColor)
                    .frame(width: 19, height: 19)
                    .overlay(Circle().strokeBorder(.white, lineWidth: 2.5))
                    .shadow(color: .black.opacity(0.5), radius: 3, y: 1)
                    .offset(x: px * discSize, y: py * discSize)
                    .allowsHitTesting(false)
            }
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { value in
                        if !isDragging {
                            isDragging = true
                            onDragStateChanged?(true)
                        }
                        let nx = min(1, max(0, Double(value.location.x / discSize)))
                        let ny = min(1, max(0, Double(value.location.y / discSize)))
                        var next = pickerState
                        next.s = min(1, max(0, (nx - 0.12) / 0.76))
                        next.v = min(1, max(0, 1.0 - (ny - 0.14) / 0.72))
                        commitState(next)
                    }
                    .onEnded { _ in
                        isDragging = false
                        onDragStateChanged?(false)
                        firePulse(currentSolidHex)
                        onCommit?(hex)
                    }
            )

            // Upper Semicircle Colour Crown + Bottom Rainbow Hue Arc
            upperAndHueArcOverlay(solidColor: solidColor, pureColor: pureColor)
        }
        .frame(width: orbStageSize, height: orbStageSize)
    }

    private func upperAndHueArcOverlay(solidColor: Color, pureColor: Color) -> some View {
        let mid = orbStageSize / 2
        let hueColors: [Color] = (0...12).map { idx in
            let deg = (Double(idx) / 12.0) * 359.0
            return Color(pixerateCss: formatHex(hsvToRgb(HsvColor(h: deg, s: 1, v: 1, alpha: 1))))
        }
        let kt = pickerState.h / 360.0
        let kAngle = (165.0 - kt * 150.0) * .pi / 180.0
        let kx = cos(kAngle) * arcRadius
        let ky = sin(kAngle) * arcRadius

        return ZStack {
            // Subtle track under upper colour crown
            arcPath(cx: mid, cy: mid, r: arcRadius, startDeg: 195, endDeg: 345, clockwise: false)
                .stroke(.white.opacity(0.14), style: StrokeStyle(lineWidth: 10, lineCap: .round))
                .allowsHitTesting(false)

            // Upper Semicircle Colour Crown: full vibrant colour at rest (9.5pt), swells on drag (14pt)
            arcPath(cx: mid, cy: mid, r: arcRadius, startDeg: 195, endDeg: 345, clockwise: false)
                .stroke(
                    solidColor.opacity(isDragging ? 1.0 : 0.96),
                    style: StrokeStyle(lineWidth: isDragging ? 14 : 9.5, lineCap: .round)
                )
                .shadow(color: solidColor.opacity(isDragging ? 0.70 : 0.42), radius: isDragging ? 9 : 4)
                .animation(reduceMotion ? nil : .timingCurve(0.23, 1, 0.32, 1, duration: 0.17), value: isDragging)
                .allowsHitTesting(false)

            // Bottom Rainbow Hue Arc
            arcPath(cx: mid, cy: mid, r: arcRadius, startDeg: 165, endDeg: 15, clockwise: true)
                .stroke(
                    AngularGradient(
                        gradient: Gradient(colors: hueColors),
                        center: .center,
                        startAngle: .degrees(165),
                        endAngle: .degrees(15)
                    ),
                    style: StrokeStyle(lineWidth: 7, lineCap: .round)
                )
                .allowsHitTesting(false)

            // Generous invisible hit arc for smooth hue scrubbing
            arcPath(cx: mid, cy: mid, r: arcRadius, startDeg: 165, endDeg: 15, clockwise: true)
                .stroke(.clear, style: StrokeStyle(lineWidth: 26, lineCap: .round))
                .contentShape(arcPath(cx: mid, cy: mid, r: arcRadius, startDeg: 165, endDeg: 15, clockwise: true).strokedPath(StrokeStyle(lineWidth: 26, lineCap: .round)))
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            if !isDragging {
                                isDragging = true
                                onDragStateChanged?(true)
                            }
                            let lx = Double(value.location.x - mid)
                            let ly = Double(value.location.y - mid)
                            var deg = (atan2(ly, lx) * 180.0 / .pi).truncatingRemainder(dividingBy: 360.0)
                            if deg < 0 { deg += 360.0 }
                            if deg > 270 { deg = 15 }
                            let clampedDeg = min(165.0, max(15.0, deg))
                            let t = min(1.0, max(0.0, (165.0 - clampedDeg) / 150.0))
                            commitState(pickerState.updatingHue(t >= 1.0 ? 0.9999 : t))
                        }
                        .onEnded { _ in
                            isDragging = false
                            onDragStateChanged?(false)
                            firePulse(currentSolidHex)
                            onCommit?(hex)
                        }
                )

            // Hue Knob
            Circle()
                .fill(pureColor)
                .frame(width: 15, height: 15)
                .overlay(Circle().strokeBorder(.white, lineWidth: 2.5))
                .shadow(color: .black.opacity(0.4), radius: 3, y: 1)
                .offset(x: kx, y: ky)
                .allowsHitTesting(false)
        }
        .frame(width: orbStageSize, height: orbStageSize)
    }

    private var alphaRow: some View {
        HStack(spacing: 8) {
            GeometryReader { geo in
                let w = max(1, geo.size.width)
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(.primary.opacity(0.10))
                        .overlay(
                            LinearGradient(
                                colors: [Color(pixerateCss: currentSolidHex).opacity(0), Color(pixerateCss: currentSolidHex)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                            .clipShape(Capsule())
                        )
                        .overlay(Capsule().strokeBorder(.primary.opacity(0.14), lineWidth: 1))

                    Circle()
                        .fill(Color(pixerateCss: currentSolidHex))
                        .frame(width: 14, height: 14)
                        .overlay(Circle().strokeBorder(.white, lineWidth: 2))
                        .shadow(color: .black.opacity(0.45), radius: 3, y: 1)
                        .offset(x: clamp(pickerState.alpha, 0, 1) * (w - 14))
                }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            if !isDragging {
                                isDragging = true
                                onDragStateChanged?(true)
                            }
                            let t = min(1, max(0, Double(value.location.x / w)))
                            commitState(pickerState.updatingAlpha(t))
                        }
                        .onEnded { _ in
                            isDragging = false
                            onDragStateChanged?(false)
                            onCommit?(hex)
                        }
                )
            }
            .frame(height: 16)

            Text("\(Int((pickerState.alpha * 100).rounded()))%")
                .font(.system(size: 11, design: .monospaced))
                .foregroundStyle(.secondary)
                .frame(width: 36, alignment: .trailing)
        }
    }

    private func arcPath(cx: CGFloat, cy: CGFloat, r: CGFloat, startDeg: Double, endDeg: Double, clockwise: Bool) -> Path {
        Path { p in
            p.addArc(
                center: CGPoint(x: cx, y: cy),
                radius: r,
                startAngle: .degrees(startDeg),
                endAngle: .degrees(endDeg),
                clockwise: clockwise
            )
        }
    }

    private func syncFromExternal(_ raw: String) {
        if let parsed = ColorPickerState.fromColor(raw, previous: pickerState) {
            pickerState = parsed
            if !isEditingHex {
                var opaque = parsed
                opaque.alpha = 1
                hexDraft = opaque.toHex(forceAlpha: false).uppercased()
            }
        }
    }

    private func commitState(_ next: ColorPickerState) {
        pickerState = next
        var opaque = next
        opaque.alpha = 1
        hexDraft = opaque.toHex(forceAlpha: false).uppercased()
        hex = (showAlpha ? next : opaque).toHex(forceAlpha: false)
    }

    private func commitHexDraft() {
        guard let parsed = ColorPickerState.fromColor(hexDraft, previous: pickerState) else {
            hexDraft = currentSolidHex.uppercased()
            return
        }
        let next = showAlpha ? ColorPickerState(h: parsed.h, s: parsed.s, v: parsed.v, alpha: pickerState.alpha) : parsed
        commitState(next)
        firePulse(currentSolidHex)
        onCommit?(hex)
    }

    private func firePulse(_ color: String) {
        onReleasePulse?(color)
        guard pulseEffect, !reduceMotion else { return }
        let now = Date()
        pulses.removeAll { now.timeIntervalSince($0.start) >= 0.55 }
        pulses.append(OrbReleasePulse(start: now, color: color))
    }

    private func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
        min(hi, max(lo, v))
    }
}

#Preview("Luminous Orb") {
    @Previewable @State var hex = "#6a0dad"
    LuminousColorOrbView(hex: $hex, showAlpha: true)
        .padding()
        .frame(width: 290)
}
