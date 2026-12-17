import CoreGraphics
import PixerateCore
import PixeratePaint
import PixerateRaster
import SwiftUI

// MARK: - Shared controls

/**
 * A labelled slider (`PaintSlider`). `onChange` runs while dragging; `onCommit` (if given) runs
 * once on release, for settings that are undo steps, and the slider shows its draft meanwhile.
 */
public struct PaintSliderRow: View {
    let label: String
    let value: Double
    let range: ClosedRange<Double>
    let step: Double
    /// Shown value = value × scale (percent controls).
    var displayScale: Double = 1
    var unit: String = ""
    var onChange: ((Double) -> Void)?
    var onCommit: ((Double) -> Void)?
    @State private var draft: Double?

    public init(label: String, value: Double, range: ClosedRange<Double>, step: Double, displayScale: Double = 1, unit: String = "", onChange: ((Double) -> Void)? = nil, onCommit: ((Double) -> Void)? = nil) {
        self.label = label
        self.value = value
        self.range = range
        self.step = step
        self.displayScale = displayScale
        self.unit = unit
        self.onChange = onChange
        self.onCommit = onCommit
    }

    private func text(_ v: Double) -> String {
        let shown = v * displayScale
        let digits = step * displayScale >= 1 ? 0 : 2
        return String(format: "%.\(digits)f", shown) + (unit.isEmpty ? "" : " \(unit)")
    }

    public var body: some View {
        let shown = draft ?? value
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(label).foregroundStyle(.secondary)
                Spacer()
                Text(text(shown)).monospacedDigit()
            }
            .font(.caption)
            Slider(
                value: Binding(get: { Swift.min(range.upperBound, Swift.max(range.lowerBound, shown)) }, set: { v in
                    if onCommit != nil { draft = v }
                    onChange?(v)
                }),
                in: range,
                step: step,
                onEditingChanged: { editing in
                    if !editing, let d = draft {
                        onCommit?(d)
                        draft = nil
                    }
                }
            )
            .accessibilityLabel(label)
            .controlSize(.small)
        }
    }
}

/// A `#rrggbb` string from a CGColor (converted to sRGB).
func hexOf(_ c: CGColor) -> String? {
    guard let srgb = c.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil), let comps = srgb.components, comps.count >= 3 else { return nil }
    let v = comps.prefix(3).map { Int((Swift.min(1, Swift.max(0, $0)) * 255).rounded()) }
    return String(format: "#%02x%02x%02x", v[0], v[1], v[2])
}

/// A CGColor for `#rrggbb`.
func cgColor(_ hex: String) -> CGColor {
    let s = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    let v = UInt32(s.prefix(6), radix: 16) ?? 0
    return CGColor(srgbRed: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
}

/// A colour well that sets a `#rrggbb` value.
struct HexColorPicker: View {
    let label: String
    let hex: String
    let onChange: (String) -> Void

    var body: some View {
        ColorPicker(label, selection: Binding(get: { cgColor(hex) }, set: { c in if let h = hexOf(c), h != hex { onChange(h) } }), supportsOpacity: false)
    }
}

/// A section heading.
struct PanelHeading: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
    }
}

/// One choice of a `PaintPickerRow`.
struct PaintPickerOption: Hashable {
    let value: String
    let label: String
}

/**
 * A menu of choices with its label on the left and the picked choice on the right, in the row's
 * font. A bare menu `Picker` drops its label on iPadOS, draws its value in body text whatever the
 * font, and wraps when squeezed into a row.
 */
struct PaintPickerRow: View {
    let label: String
    let options: [PaintPickerOption]
    let selection: Binding<String>

    var body: some View {
        let current = options.first { $0.value == selection.wrappedValue }?.label ?? selection.wrappedValue
        HStack(spacing: 8) {
            Text(label).foregroundStyle(.secondary).lineLimit(1).fixedSize()
            Spacer(minLength: 0)
            Menu {
                Picker(label, selection: selection) {
                    ForEach(options, id: \.value) { o in Text(o.label).tag(o.value) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            } label: {
                HStack(spacing: 4) {
                    Text(current).lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down").imageScale(.small)
                }
            }
            .fixedSize()
            .accessibilityLabel(label)
            .accessibilityValue(current)
        }
    }
}

/// The blend menu (`PaintUITables.blendMenu`) as a picker with a section per group.
struct BlendMenuPicker: View {
    let label: String
    let groups: [PaintUIBlendMenuItem]
    let value: String
    var passThrough = false
    let onChange: (String) -> Void

    var body: some View {
        Picker(label, selection: Binding(get: { value }, set: { onChange($0) })) {
            if passThrough { Text("Pass through").tag("pass-through") }
            ForEach(groups, id: \.label) { g in
                Section(g.label) {
                    ForEach(g.modes, id: \.id) { m in Text(m.label).tag(m.id).help(m.description ?? "") }
                }
            }
        }
    }
}

// MARK: - Toolbar

/// A stencil a toolbar lays with one click, centred on the canvas (`quickStencil`).
public func quickStencil(_ kind: String, _ canvas: PaintCanvas) -> JSONObject {
    let w = Double(canvas.width), h = Double(canvas.height)
    func pt(_ x: Double, _ y: Double) -> JSONValue { ["x": .number(x), "y": .number(y)] }
    switch kind {
    case "ruler": return ["kind": "ruler", "from": pt(w * 0.1, h / 2), "to": pt(w * 0.9, h / 2)]
    case "circle": return ["kind": "arc", "center": pt(w / 2, h / 2), "radius": .number(Swift.min(w, h) * 0.3)]
    case "ellipse-mask": return ["kind": "shape", "shape": "ellipse", "rect": ["x": .number(w * 0.2), "y": .number(h * 0.2), "width": .number(w * 0.6), "height": .number(h * 0.6)]]
    default: return ["kind": "line", "from": pt(w / 2, 0), "to": pt(w / 2, h)]
    }
}

/**
 * Tools (from `PaintUITables.tools`, the ones this port handles), undo / redo, view rotation,
 * mirroring, reset and fit, the symmetry and perspective guides, stencils and the drawing hand
 * (`PaintToolbar`).
 */
public struct PaintToolbarView: View {
    let model: PaintEditorModel
    @State private var exportFile: PaintExportFile?
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let guides = model.guides
        let canvas = model.canvas
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                Picker("Tool", selection: Binding(get: { model.tool }, set: { model.tool = $0 })) {
                    ForEach(model.toolRows, id: \.id) { t in Text(t.label).tag(t.id).help("\(t.label) (\(t.key.uppercased()))") }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                if model.tool == "fill" {
                    Divider().frame(height: 16)
                    Picker("Fill reference", selection: Binding(get: { model.fillOptions.reference }, set: { model.fillOptions.reference = $0 })) {
                        Text("All layers").tag("all")
                        Text("Active layer").tag("layer")
                        ForEach(model.layers.filter { $0.type == "pixel" }, id: \.id) { l in Text("Ref: \(l.name)").tag(l.id) }
                    }
                    .fixedSize()
                    Stepper("Tol \(Int(model.fillOptions.tolerance))", value: Binding(get: { model.fillOptions.tolerance }, set: { model.fillOptions.tolerance = $0 }), in: 0...255, step: 4)
                        .fixedSize()
                    Stepper("Gap \(Int(model.fillOptions.closeGap))px", value: Binding(get: { model.fillOptions.closeGap }, set: { model.fillOptions.closeGap = $0 }), in: 0...32, step: 1)
                        .fixedSize()
                    Stepper("Expand \(Int(model.fillOptions.expand))px", value: Binding(get: { model.fillOptions.expand }, set: { model.fillOptions.expand = $0 }), in: -16...16, step: 1)
                        .fixedSize()
                    Toggle("Wet", isOn: Binding(get: { model.fillOptions.wet }, set: { model.fillOptions.wet = $0 })).toggleStyle(.button)
                }
                Divider().frame(height: 16)
                Button("Undo") { model.undo() }.disabled(model.undoLabel == nil).help(model.undoLabel.map { "Undo \($0)" } ?? "Undo")
                Button("Redo") { model.redo() }.disabled(model.redoLabel == nil).help(model.redoLabel.map { "Redo \($0)" } ?? "Redo")
                Divider().frame(height: 16)
                Button { model.rotateView(by: -15) } label: { Image(systemName: "rotate.left") }.accessibilityLabel("Rotate view left")
                Button { model.rotateView(by: 15) } label: { Image(systemName: "rotate.right") }.accessibilityLabel("Rotate view right")
                Toggle("Mirror view", isOn: Binding(get: { model.view.mirror }, set: { _ in model.toggleMirror() })).toggleStyle(.button)
                Button("Fit") { model.fitView() }
                Button("Reset view") { model.resetView() }
                Divider().frame(height: 16)
                Picker("Symmetry", selection: Binding(get: { guides.symmetry.mode }, set: { model.setSymmetry($0) })) {
                    ForEach(SYMMETRY_MODES, id: \.self) { Text($0).tag($0) }
                }
                .fixedSize()
                Toggle("Perspective", isOn: Binding(get: { guides.perspective.enabled }, set: { on in
                    model.attempt { _ = try model.controller.setPerspective(on ? ["enabled": true, "points": guides.perspective.points.isEmpty ? [["x": .number(Double(canvas.width) / 2), "y": .number(Double(canvas.height) * 0.4)]] : .array(guides.perspective.points.map { ["x": .number($0.x), "y": .number($0.y)] })] : ["enabled": false]) }
                }))
                .toggleStyle(.button)
                Menu("Stencils") {
                    Button("Ruler") { model.attempt { _ = try model.controller.addStencil(quickStencil("ruler", canvas)) } }
                    Button("Circle") { model.attempt { _ = try model.controller.addStencil(quickStencil("circle", canvas)) } }
                    Button("Mask") { model.attempt { _ = try model.controller.addStencil(quickStencil("ellipse-mask", canvas)) } }
                    if !guides.stencils.isEmpty { Button("Clear stencils") { model.attempt { _ = try model.controller.removeStencils(nil) } } }
                }
                .fixedSize()
                Button(model.hand == "right" ? "Right-handed" : "Left-handed") { model.toggleHand() }.help("Which hand holds the pen (palm rejection)")
                Divider().frame(height: 16)
                Menu("Export") {
                    Button("PNG image…") { Task { exportFile = await model.exportFile(.png) } }
                    Button("PNG at 2× (repainted)…") { Task { exportFile = await model.exportFile(.png, scale: 2) } }
                    Button("Photoshop (PSD)…") { Task { exportFile = await model.exportFile(.psd) } }
                    if model.liveAnimation != nil {
                        Button("PNG at the moment shown…") { Task { exportFile = await model.exportFile(.png, time: model.effectPlayback.time) } }
                    }
                }
                .fixedSize()
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
        }
        .controlSize(.small)
        .fileExporter(
            isPresented: Binding(get: { exportFile != nil }, set: { if !$0 { exportFile = nil } }),
            document: exportFile, contentType: exportFile?.format.contentType ?? .png,
            defaultFilename: "Painting.\(exportFile?.format.rawValue ?? "png")"
        ) { result in
            if case .failure(let e) = result { model.error = e.localizedDescription }
            exportFile = nil
        }
    }
}

// MARK: - Brush

/**
 * The brushes this port paints with, by category, and the active brush's options from
 * `PaintUITables.brushOptions` (size, hardness, opacity, flow, smoothing); what a paint-carrying
 * brush holds, with Load and Clean; and "Keep my colour" (`BrushPanel`).
 */
public struct PaintBrushPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let brush = model.brush
        let brushes = model.brushes
        // Specialty paint (ferrofluid, UV and thermochromic ink, iridescence, ghost, mutation, live patterns) is listed apart (`brushLibraryGroups`).
        let special = Set(brushes.filter { model.isSpecialtyBrush($0.id) }.map(\.id))
        let standard = brushes.filter { !special.contains($0.id) }
        let categories = standard.reduce(into: [String]()) { if !$0.contains($1.category) { $0.append($1.category) } }
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Brush")
            Picker("Brush", selection: Binding(get: { brush.id }, set: { model.selectBrush($0) })) {
                if !brushes.contains(where: { $0.id == brush.id }) { Text(brush.name).tag(brush.id) }
                ForEach(categories, id: \.self) { cat in
                    Section(cat.capitalized) {
                        ForEach(standard.filter { $0.category == cat }, id: \.id) { b in Text(b.name).tag(b.id) }
                    }
                }
                if !special.isEmpty {
                    Section("Specialty") {
                        ForEach(brushes.filter { special.contains($0.id) }, id: \.id) { b in Text(b.name).tag(b.id) }
                    }
                }
            }
            .labelsHidden()
            PaintSpecialtyGuideCard(model: model, onOpenSpecialtyPanel: { model.tab = .specialty })
            ForEach(model.tables.brushOptions, id: \.id) { item in
                PaintSliderRow(label: item.label, value: model.brushOption(item), range: item.min...item.max, step: item.step, displayScale: item.displayScale ?? 1, unit: item.unit) { model.setBrushOption(item, $0) }
            }
            if brush.ghost != nil {
                ForEach(model.ghostSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.ghostValue(item.path), range: item.min...item.max, step: item.step) { model.setGhostValue(item.path, $0) }
                }
            }
            if brush.mutation != nil {
                ForEach(model.mutationSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.mutationValue(item.path), range: item.min...item.max, step: item.step) { model.setMutationValue(item.path, $0) }
                }
                Text(model.hasMutationAgent ? "Agent connected" : "No agent connected — mutation paint will stay as ordinary paint")
                    .font(.caption2)
                    .foregroundStyle(model.hasMutationAgent ? Color.secondary : Color.orange)
            }
            if brush.engine == "vortex" || (brush.engine == "wet" && brush.wet.tool == "vortex") {
                ForEach(model.vortexSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.vortexValue(item.path), range: item.min...item.max, step: item.step) { model.setVortexValue(item.path, $0) }
                }
                Picker("Direction", selection: Binding(get: { model.vortexDirection }, set: { model.setVortexDirection($0) })) {
                    Text("Follow shape").tag("follow")
                    Text("Clockwise").tag("cw")
                    Text("Counter-clockwise").tag("ccw")
                }
                .font(.caption)
            }
            if brush.engine == "sticker" {
                Picker("Animated frames", selection: Binding(get: { model.stickerFrameMode }, set: { model.setStickerFrameMode($0) })) {
                    Text("Play as drawn").tag("perform")
                    Text("Random frame").tag("random")
                }
                .font(.caption)
            }
            if brush.engine == "antimatter" {
                Picker("Invert colours in", selection: Binding(get: { model.antimatterInvertMode }, set: { model.setAntimatterInvertMode($0) })) {
                    Text(model.tables.labels.invertModes.rgb).tag("rgb")
                    Text(model.tables.labels.invertModes.oklab).tag("oklab")
                }
                .font(.caption)
                ForEach(model.antimatterSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.antimatterValue(item.path), range: item.min...item.max, step: item.step) { model.setAntimatterValue(item.path, $0) }
                }
            }
            if brush.engine == "ripple" {
                ForEach(model.rippleSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.rippleValue(item.path), range: item.min...item.max, step: item.step) { model.setRippleValue(item.path, $0) }
                }
            }
            if brush.engine == "mixer" || brush.behavior.dirty {
                HStack(spacing: 6) {
                    Text("Carries").foregroundStyle(.secondary)
                    RoundedRectangle(cornerRadius: 3).fill(carried.map { Color(hex: $0) } ?? .clear).frame(width: 16, height: 16).overlay(RoundedRectangle(cornerRadius: 3).stroke(.secondary)).accessibilityLabel("Brush load")
                    if brush.engine == "mixer" { Button("Load") { model.attempt { _ = try model.controller.loadMixerBrush() } } }
                    Button("Clean") { _ = model.controller.cleanMixerBrush(brush.engine == "mixer") }
                }
                .font(.caption)
            }
            Toggle("Keep my colour when choosing a brush", isOn: Binding(get: { model.colorLocked }, set: { model.setColorLocked($0) })).font(.caption)
            // Every facet of the brush, as the TypeScript `BrushEditor` lists them (`brushEditorSections`).
            DisclosureGroup("Edit brush") { PaintBrushEditor(model: model).padding(.top, 4) }
                .font(.caption)
        }
    }

    /// What the brush carries (picked-up paint, else loaded paint) as #rrggbb (`brushLoadColor`).
    private var carried: String? {
        _ = model.revision
        let load = model.controller.mixerLoad
        guard let c = load.pickup ?? load.reservoir else { return nil }
        let v = c.prefix(3).map { Int(($0 * 255).rounded()) }
        return String(format: "#%02x%02x%02x", v[0], v[1], v[2])
    }
}

// MARK: - Colour

/// The paint and second colours, hex entry, swap, and the swatches (`ColorPanel`).
public struct PaintColorPanel: View {
    let model: PaintEditorModel
    @State private var hexDraft = ""
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let color = model.color
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Colour")
            HexColorPicker(label: "Paint colour", hex: color) { model.setColor($0) }
            HexColorPicker(label: "Second colour", hex: model.secondaryColor) { model.setSecondaryColor($0) }
            HStack {
                TextField("Hex colour", text: $hexDraft)
                    .textFieldStyle(.roundedBorder)
                    .font(.body.monospaced())
                    .onSubmit { model.setColor(hexDraft.hasPrefix("#") ? hexDraft : "#\(hexDraft)") }
                    .onAppear { hexDraft = color }
                    .onChange(of: color) { _, c in hexDraft = c }
                Button("Swap") { model.swapColors() }.help("Swap colours (X)")
            }
            if let image = model.imagePaint, let status = model.imagePaintStatusLabel {
                HStack {
                    Text(status.label)
                        .lineLimit(1)
                        .foregroundStyle(status.ready ? Color.primary : Color.orange)
                        .help(image.blocked ?? status.label)
                        .accessibilityIdentifier("image-paint-status")
                    Picker("Image fit", selection: Binding(get: { image.fit }, set: { model.setImagePaintFit($0) })) {
                        ForEach(model.imagePaintFits, id: \.id) { f in Text(f.label).tag(f.id) }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
            }
            PanelHeading("Swatches")
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(22), spacing: 4), count: 8), alignment: .leading, spacing: 4) {
                ForEach(Array(model.swatches.enumerated()), id: \.offset) { i, s in
                    Button { model.setColor(s.color) } label: {
                        RoundedRectangle(cornerRadius: 3).fill(Color(hex: s.color)).frame(width: 22, height: 22)
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(s.color == color ? Color.primary : Color.secondary.opacity(0.4), lineWidth: s.color == color ? 2 : 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Paint with \(s.name ?? s.color)")
                    .contextMenu { Button("Remove swatch") { model.removeSwatch(i) } }
                }
                Button { model.addSwatch() } label: { Image(systemName: "plus").frame(width: 22, height: 22) }.buttonStyle(.plain).accessibilityLabel("Add the paint colour as a swatch")
            }
        }
    }
}

@MainActor
private func imagePaintPreviewModel(ready: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    _ = try? model.controller.prepareImageSource(id: "render", name: "Render", progress: 0.4)
    _ = try? model.controller.setImagePaint(image: "render")
    if ready {
        let red = [UInt8](repeating: 0, count: 64).enumerated().map { $0.offset % 4 == 0 || $0.offset % 4 == 3 ? UInt8(255) : 0 }
        _ = try? model.controller.addImageSource(png: pngDataUrl(4, 4, red), id: "render")
    }
    return model
}

#Preview("Image paint preparing") {
    PaintColorPanel(model: imagePaintPreviewModel(ready: false)).padding().frame(width: 280)
}

#Preview("Image paint ready") {
    PaintColorPanel(model: imagePaintPreviewModel(ready: true)).padding().frame(width: 280)
}

// MARK: - Paper

/**
 * The paper library by family, the paper's colour, the grain sliders this port draws (from
 * `PaintUITables.sliders.paper`; each change one undo step, committed on release), mirror tiling
 * and a new sheet (`PaperPanel`).
 */
public struct PaintPaperPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let paper = model.paper
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Paper")
            Picker("Paper", selection: Binding(get: { paper.preset }, set: { model.setPaperPreset($0) })) {
                ForEach(PAPER_FAMILIES, id: \.self) { family in
                    Section(family.capitalized) {
                        ForEach(PAPER_LIBRARY.filter { $0.family == family }, id: \.preset) { p in Text(p.name).tag(p.preset) }
                    }
                }
            }
            .labelsHidden()
            HexColorPicker(label: "Paper colour", hex: paper.color) { model.setPaperColor($0) }
            ForEach(model.paperSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.paperValue(c.path), range: c.min...c.max, step: c.step, onCommit: { model.setPaperValue(c.path, $0) })
            }
            Toggle("Mirror tiling", isOn: Binding(get: { paper.tiling == "mirror" }, set: { on in model.attempt { _ = try model.controller.setPaper(["tiling": .string(on ? "mirror" : "repeat")]) } }))
            Button("New sheet") { model.newSheet() }
            PaintLightPanel(model: model)
            PaintTimeMachinePanel(model: model)
            PaintCulturePanel(model: model)
        }
    }
}

/// Time machine (`TimeMachinePanel`): non-destructive ageing preview (years, varnish, cracks, fading, dust, seed), Bake age, X-ray radiograph view toggle, and a quick button to select the `paint-scraper` brush preset.
public struct PaintTimeMachinePanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let age = model.age
        let isAged = age.years > 0 && (age.varnish > 0 || age.cracks > 0 || age.fading > 0 || age.dust > 0)
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Time machine")
            Toggle("X-ray radiograph view", isOn: Binding(get: { model.xrayView }, set: { model.setXrayView($0) }))
            ForEach(model.ageSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.ageValue(c.path), range: c.min...c.max, step: c.step, unit: c.path == "years" ? "yr" : "", onChange: { model.setAge(c.path, $0) })
            }
            HStack(spacing: 4) {
                Button("Fresh (0 yr)") { model.setAgeYears(0) }.disabled(age.years == 0)
                Button("Age 300 yr") { model.setAgeYears(300) }
                Button("New crack seed") { model.newAgeSeed() }
                Button("Bake age") { model.bakeAge() }.disabled(!isAged)
            }
            .controlSize(.small)
            Button("Use Paint Scraper brush") { model.selectBrush("paint-scraper") }
                .controlSize(.small)
        }
    }
}

/// Biopaint (`CulturePanel`): living mycelial ink brush controls, colony status, manual Grow / Pause / Kill actions, and grow-while-closed toggle.
public struct PaintCulturePanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let state = model.cultures
        let enabled = model.brushHasCulture
        let activeId = model.activeLayer?.id
        let activeSummary = activeId.flatMap { id in state.layers.first { $0.layerId == id } }
        let totalTips = state.layers.reduce(0) { $0 + $1.tips }
        let totalSegments = state.layers.reduce(0) { $0 + $1.segments }
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                PanelHeading("Biopaint (mycelial ink)")
                Spacer()
                Toggle("Carry spores", isOn: Binding(get: { enabled }, set: { model.setBrushCultureEnabled($0) }))
                    .toggleStyle(.switch)
                    .controlSize(.mini)
            }
            if enabled {
                ForEach(model.cultureSliders, id: \.path) { item in
                    PaintSliderRow(label: item.label, value: model.cultureValue(item.path), range: item.min...item.max, step: item.step) {
                        model.setCultureValue(item.path, $0)
                    }
                }
            }
            HStack(spacing: 4) {
                Button("Grow +24") { model.growCultures(steps: 24) }.disabled(totalTips == 0)
                Button(state.paused ? "Resume" : "Pause") { model.setCulturePaused(!state.paused) }.disabled(totalTips == 0)
                Button("Kill colony") { model.removeCultures(layerId: activeId) }.disabled((activeSummary?.tips ?? 0) == 0)
            }
            .controlSize(.small)
            Toggle("Grow while closed", isOn: Binding(get: { state.growWhileClosed }, set: { model.setCultureOptions(growWhileClosed: $0) }))
                .font(.caption)
            if totalTips > 0 || totalSegments > 0 {
                Text("\(totalTips) living tips · \(totalSegments) segments · \( activeSummary?.status ?? "idle")")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

/// Ferrofluid & magnets (`FerroPanel`): add/adjust/remove magnets on the canvas, inspect active spike stats, and cure liquid ferrofluid into permanent impasto relief.
public struct PaintFerroPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let magnets = model.magnets
        let ferro = model.ferrofluid
        let hasFerro = ferro?["ferro"] == .bool(true)
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Ferrofluid & magnets")
            HStack(spacing: 4) {
                Button("Add magnet") { model.addMagnet() }
                if !magnets.isEmpty {
                    Button("Clear magnets") { model.removeMagnets() }
                }
                Button("Cure ferrofluid") { model.cureFerrofluid() }.disabled(!hasFerro)
            }
            .controlSize(.small)
            if hasFerro, let ferro {
                let spikes = Int(ferro["activeSpikeArea"]?.numberValue ?? 0)
                let maxH = Int(ferro["maxSpikeHeight"]?.numberValue ?? 0)
                Text("Liquid ferrofluid · \(spikes) spike px (max \(maxH))")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            ForEach(magnets, id: \.id) { m in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text("\(m.id) (\(Int(m.x.rounded())), \(Int(m.y.rounded())))").font(.caption).bold()
                        Spacer()
                        Button { model.removeMagnets([m.id]) } label: { Image(systemName: "minus.circle") }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Remove magnet \(m.id)")
                    }
                    PaintSliderRow(label: "Strength", value: m.strength, range: -1...1, step: 0.05, onCommit: { model.updateMagnet(m.id, strength: $0) })
                    PaintSliderRow(label: "Radius", value: m.radius, range: 8...400, step: 4, unit: "px", onCommit: { model.updateMagnet(m.id, radius: $0) })
                }
            }
        }
    }
}

/// Portal paint (#1011, `PortalsPanel`): pick the portal brush, list the portals, remove one or clear them all.
public struct PaintPortalsPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let portals = model.portals
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Portals")
            Text("Paint two or more portals with the Portal brush: a stroke that crosses into one also paints out of all the others, turned by the difference in their angles (at most \(MAX_PORTALS)).")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Portal brush") { model.selectBrush("portal-paint") }
                if !portals.isEmpty {
                    Button("Clear portals") { model.clearPortals() }
                }
            }
            .controlSize(.small)
            ForEach(portals, id: \.id) { p in
                HStack {
                    Text("\(p.id) (\(Int(p.center.x.rounded())), \(Int(p.center.y.rounded()))) · \(Int(p.angle.rounded()))°").font(.caption)
                    Spacer()
                    Button { model.removePortals([p.id]) } label: { Image(systemName: "minus.circle") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Remove portal \(p.id)")
                }
            }
        }
    }
}

@MainActor
private func portalsPreviewModel(count: Int) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    let paths: [[PenPoint]] = [
        [PenPoint(x: 30, y: 20), PenPoint(x: 30, y: 60)],
        [PenPoint(x: 90, y: 90), PenPoint(x: 140, y: 90)],
    ]
    for path in paths.prefix(count) { _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "portal-paint"), points: path) }
    return model
}

#Preview("No portals") {
    PaintPortalsPanel(model: portalsPreviewModel(count: 0)).padding().frame(width: 280)
}

#Preview("Two portals") {
    PaintPortalsPanel(model: portalsPreviewModel(count: 2)).padding().frame(width: 280)
}

/// Echo paint (#838): the echo brush, the echo clock and the echoes waiting on it.
public struct PaintEchoesPanel: View {
    @Bindable var model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let state = model.echoes
        let pending = state?.pending ?? []
        let clock = state?.clock ?? 0
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Echoes")
            Text("Paint with an echo brush: the stroke repeats itself, fainter and drifting, as time passes on the echo clock (\(String(format: "%.1f", clock)) s).")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Echo brush") { model.selectBrush("echo-ink") }
                Toggle("Play", isOn: $model.echoClockRunning).toggleStyle(.button)
                Button("+1 s") { model.advanceEchoes(seconds: 1) }.disabled(pending.isEmpty)
                if !pending.isEmpty {
                    Button("Silence") { model.silenceEchoes() }
                }
            }
            .controlSize(.small)
            ForEach(pending.prefix(8), id: \.id) { e in
                HStack {
                    Text("\(e.id) · \(e.strokeId) #\(e.n) in \(String(format: "%.1f", Swift.max(0, e.at - clock))) s").font(.caption)
                    Spacer()
                    Button { model.silenceEchoes(strokeId: e.strokeId) } label: { Image(systemName: "speaker.slash") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Silence the echoes of \(e.strokeId)")
                }
            }
        }
    }
}

@MainActor
private func echoesPreviewModel(painted: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    if painted {
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "echo-ink"), points: [PenPoint(x: 30, y: 20), PenPoint(x: 40, y: 70)])
        _ = try? model.controller.advanceEchoes(seconds: 1)
    }
    return model
}

#Preview("No echoes") {
    PaintEchoesPanel(model: echoesPreviewModel(painted: false)).padding().frame(width: 280)
}

#Preview("Echoes waiting") {
    PaintEchoesPanel(model: echoesPreviewModel(painted: true)).padding().frame(width: 280)
}

/// Gravity paint (#840): the gravity brushes and the wells strokes laid, each flipped between attract and repel or removed.
public struct PaintGravityPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let wells = model.gravityWells
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Gravity wells")
            Text("Draw a well, then paint wet paint near it: the water flows toward it (or away, with antigravity).")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Well") { model.selectBrush("gravity-well") }
                Button("Antigravity") { model.selectBrush("antigravity-well") }
                if !wells.isEmpty {
                    Button("Clear") { model.removeGravityWells(wells.map(\.id)) }
                }
            }
            .controlSize(.small)
            ForEach(wells, id: \.id) { w in
                HStack {
                    Text("\(w.id) · \(w.sign) · mass \(String(format: "%.2f", w.mass)) · \(Int(w.reach.rounded())) px").font(.caption)
                    Spacer()
                    Button { model.toggleGravitySign(w.id) } label: { Image(systemName: "arrow.up.arrow.down") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Make \(w.id) \(w.sign == "repel" ? "attract" : "repel")")
                    Button { model.removeGravityWells([w.id]) } label: { Image(systemName: "xmark") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Remove \(w.id)")
                }
            }
        }
    }
}

@MainActor
private func gravityPreviewModel(wells: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    if wells {
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "gravity-well"), points: [PenPoint(x: 20, y: 90), PenPoint(x: 140, y: 90)])
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "antigravity-well"), points: [PenPoint(x: 20, y: 20), PenPoint(x: 140, y: 30)])
    }
    return model
}

#Preview("No gravity wells") {
    PaintGravityPanel(model: gravityPreviewModel(wells: false)).padding().frame(width: 280)
}

#Preview("Two wells") {
    PaintGravityPanel(model: gravityPreviewModel(wells: true)).padding().frame(width: 280)
}

/// Shy paint (#839): the shy brush and how far the most moved part of each shy stroke sits from where it was laid.
public struct PaintShyPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let entries = model.shy?.entries ?? []
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Shy paint")
            Text("Paint with a shy brush, then paint near it: it moves away from the new stroke.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Shy brush") { model.selectBrush("wallflower") }
                if !entries.isEmpty {
                    Button("Calm all") { model.calmShy() }
                }
            }
            .controlSize(.small)
            ForEach(entries, id: \.id) { e in
                HStack {
                    let peak = model.controller.shyFurthest(e)
                    Text(peak.x != 0 || peak.y != 0 ? "\(e.id) · \(e.strokeId) moved up to \(peak.x), \(peak.y) px · \(e.retreats)×" : "\(e.id) · \(e.strokeId) at home · \(e.retreats)×").font(.caption)
                    Spacer()
                    Button { model.calmShy([e.id]) } label: { Image(systemName: "hand.raised") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Calm \(e.id)")
                }
            }
        }
    }
}

@MainActor
private func shyPreviewModel(scared: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "wallflower"), points: [PenPoint(x: 60, y: 20), PenPoint(x: 60, y: 100)])
    if scared {
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "marker"), points: [PenPoint(x: 85, y: 20), PenPoint(x: 85, y: 100)])
    }
    return model
}

#Preview("At home") {
    PaintShyPanel(model: shyPreviewModel(scared: false)).padding().frame(width: 280)
}

#Preview("Fled") {
    PaintShyPanel(model: shyPreviewModel(scared: true)).padding().frame(width: 280)
}

/// Undead paint (#834): the undead brush and the strokes the painting watches, resting or rising.
public struct PaintUndeadPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let state = model.undead
        let entries = state?.entries ?? []
        let clock = state?.clock ?? 0
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Undead paint")
            Text("Paint with an undead brush, then erase or cover it: it seeps back after a while, fainter each time, until it is sealed.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Undead brush") { model.selectBrush("grave-ink") }
                Button("+1 s") { model.advanceUndead(seconds: 1) }.disabled(!entries.contains { $0.at != nil })
                if !entries.isEmpty {
                    Button("Seal all") { model.sealUndead() }
                }
            }
            .controlSize(.small)
            ForEach(entries, id: \.id) { e in
                HStack {
                    Text(e.at.map { "\(e.id) · \(e.strokeId) rises in \(String(format: "%.1f", Swift.max(0, $0 - clock))) s" } ?? "\(e.id) · \(e.strokeId) resting").font(.caption)
                    Spacer()
                    Button { model.sealUndead([e.id]) } label: { Image(systemName: "lock") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Seal \(e.id)")
                }
            }
        }
    }
}

@MainActor
private func undeadPreviewModel(erased: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "grave-ink"), points: [PenPoint(x: 40, y: 20), PenPoint(x: 50, y: 100)])
    if erased {
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "eraser-hard"), points: [PenPoint(x: 45, y: 10), PenPoint(x: 45, y: 110)])
    }
    return model
}

#Preview("Resting") {
    PaintUndeadPanel(model: undeadPreviewModel(erased: false)).padding().frame(width: 280)
}

#Preview("Rising") {
    PaintUndeadPanel(model: undeadPreviewModel(erased: true)).padding().frame(width: 280)
}

/// Infection paint (#831): the infection brush and the outbreaks the painting watches, spreading or spent.
public struct PaintInfectionPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let list = model.infections
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Infection paint")
            Text("Paint with an infection brush across other paint: as time passes it spreads through the paint it touches and turns it its colour. Bare canvas stops it.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Infection brush") { model.selectBrush("contagion") }
                Button("+1 s") { model.advanceInfection(seconds: 1) }.disabled(!list.contains { !$0.spent })
                if !list.isEmpty {
                    Button("Cure all") { model.cureInfection() }
                }
            }
            .controlSize(.small)
            ForEach(list, id: \.id) { e in
                HStack {
                    Circle().fill(Color(hex: e.colour)).frame(width: 8, height: 8)
                    Text(e.spent ? "\(e.id) · \(e.strokeId) spent · \(e.infected) px" : "\(e.id) · \(e.strokeId) \(Int(e.reached)) / \(Int(e.reach)) px · \(e.infected) px").font(.caption)
                    Spacer()
                    Button { model.cureInfection([e.id]) } label: { Image(systemName: "cross.case") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Cure \(e.id)")
                }
            }
        }
    }
}

@MainActor
private func infectionPreviewModel(spread: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "marker"), points: [PenPoint(x: 20, y: 60), PenPoint(x: 140, y: 60)])
    _ = try? model.controller.paintStroke(PaintStrokeInit(color: "#16a34a", brushId: "contagion"), points: [PenPoint(x: 22, y: 60), PenPoint(x: 28, y: 60)])
    if spread { _ = try? model.controller.advanceInfection(seconds: 4) }
    return model
}

#Preview("Started") {
    PaintInfectionPanel(model: infectionPreviewModel(spread: false)).padding().frame(width: 280)
}

#Preview("Spreading") {
    PaintInfectionPanel(model: infectionPreviewModel(spread: true)).padding().frame(width: 280)
}

/// Colourshift (#862): pick the colour a thin-film paint shows face-on and at a grazing angle, see what the
/// solved film really shows, and paint with it over a dark base (`solve_colourshift`).
public struct PaintColourshiftPanel: View {
    let model: PaintEditorModel
    @State var face: String
    @State var grazing: String
    public init(model: PaintEditorModel, face: String = "#db2777", grazing: String = "#16a34a") {
        self.model = model
        _face = State(initialValue: face)
        _grazing = State(initialValue: grazing)
    }

    public var body: some View {
        let f = face, g = grazing
        let s = (try? solveColourshift(f, g)) ?? [:]
        let film = s["iridescence"]?.objectValue ?? [:]
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Colourshift")
            Text("Choose the colour face-on and at a grazing angle; the film that comes closest is solved for you. Tilt the view to see it shift.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack {
                HexColorPicker(label: "Face", hex: face) { face = $0 }
                HexColorPicker(label: "Grazing", hex: grazing) { grazing = $0 }
            }
            .font(.caption)
            HStack(spacing: 4) {
                Text("Shows").font(.caption)
                Circle().fill(Color(hex: s["face"]?.objectValue?["shows"]?.stringValue ?? "#000000")).frame(width: 10, height: 10).accessibilityLabel("Face-on colour shown")
                Image(systemName: "arrow.right").font(.caption2)
                Circle().fill(Color(hex: s["grazing"]?.objectValue?["shows"]?.stringValue ?? "#000000")).frame(width: 10, height: 10).accessibilityLabel("Grazing colour shown")
                Text("\(Int(film["thickness"]?.numberValue ?? 0)) nm, ior \(film["ior"]?.numberValue ?? 0, specifier: "%.2f")\(s["close"]?.boolValue == false ? " · closest shown" : "")").font(.caption)
            }
            Button("Paint this colourshift") { model.applyColourshift(face: f, grazing: g) }.controlSize(.small)
        }
    }
}

@MainActor
private func colourshiftPreviewModel() -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    return model
}

#Preview("Magenta to green") {
    PaintColourshiftPanel(model: colourshiftPreviewModel()).padding().frame(width: 280)
}

#Preview("Unreachable pair") {
    PaintColourshiftPanel(model: colourshiftPreviewModel(), face: "#ffffff", grazing: "#000000").padding().frame(width: 280)
}

/// Elastic paint (#832): the elastic brush (on a stroke layer) and the strokes still springy, to pluck or cure.
public struct PaintElasticPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let list = model.elasticStrokes
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Elastic paint")
            Text("Paint with an elastic brush on a stroke layer: the stroke stays springy, pulling straight between its ends. Pluck it to make it ring; cure it to keep its shape.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            HStack(spacing: 4) {
                Button("Elastic brush") { model.selectElasticBrush() }
                Button("+1 s") { model.advanceElastic(seconds: 1) }.disabled(!list.contains { $0.moving })
                if !list.isEmpty {
                    Button("Cure all") { model.cureElastic() }
                }
            }
            .controlSize(.small)
            ForEach(list, id: \.id) { e in
                HStack {
                    Text("\(e.id) · \(e.strokeId) \(e.moving ? "moving" : "settled")").font(.caption)
                    Spacer()
                    Button { model.pluckElastic(e.id) } label: { Image(systemName: "waveform.path") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Pluck \(e.id)")
                    Button { model.cureElastic([e.id]) } label: { Image(systemName: "checkmark.circle") }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Cure \(e.id)")
                }
            }
        }
    }
}

@MainActor
private func elasticPreviewModel(laid: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    if laid {
        _ = try? model.controller.addLayer(name: "Elastic", type: "strokes")
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "rubber-band"), points: [PenPoint(x: 20, y: 40), PenPoint(x: 80, y: 80), PenPoint(x: 140, y: 40)])
    }
    return model
}

#Preview("Empty") {
    PaintElasticPanel(model: elasticPreviewModel(laid: false)).padding().frame(width: 280)
}

#Preview("Springy") {
    PaintElasticPanel(model: elasticPreviewModel(laid: true)).padding().frame(width: 280)
}

/// The virtual UV blacklight and thermochromic heat controls (`SpecialtyPanel`'s UV & heat section).
public struct PaintUvHeatPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let uv = model.uvLight
        let heat = model.heatSummary
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("UV blacklight & heat")
            Text("UV-fluorescent ink (UV marker) glows in its own colour under the blacklight; invisible UV ink shows only under it. Thermochromic ink shifts toward its hot colour where the canvas is warm. Turn the room light down and only paint that gives light shows: glow-in-the-dark paint (Glow paint) glows and fades as time passes.")
                .font(.caption2)
                .foregroundStyle(.secondary)
            Toggle("UV blacklight", isOn: Binding(get: { uv.on }, set: { model.setUvLight(on: $0) }))
            Text(heat.hotCells > 0 ? "Canvas heat: \(Int((heat.max * 100).rounded()))% at its warmest" : "Canvas is cool")
                .font(.caption2)
                .foregroundStyle(.secondary)
            if uv.on {
                PaintSliderRow(label: "UV strength", value: uv.strength, range: 0...2, step: 0.05, onChange: { model.setUvLight(strength: $0) })
                PaintSliderRow(label: "UV ambient", value: uv.ambient, range: 0...1, step: 0.05, onChange: { model.setUvLight(ambient: $0) })
            }
            ForEach(model.roomLightSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.roomLightValue(c.path), range: c.min...c.max, step: c.step, onChange: { model.setRoomLight(level: $0) })
            }
            HStack(spacing: 4) {
                Text("Glow-in-the-dark charge: \(Int((model.glowInfo.charge * 100).rounded()))%")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Button("Let time pass") { model.advanceGlow(seconds: 30) }
            }
            .controlSize(.small)
            HStack(spacing: 4) {
                Button("Warm canvas") { model.warmCanvas() }
                Button("Step heat") { model.advanceHeat() }.disabled(heat.hotCells == 0)
                Button("Cool canvas") { model.clearHeat() }.disabled(heat.hotCells == 0)
            }
            .controlSize(.small)
        }
    }
}

@MainActor
private func uvHeatPreviewModel(dark: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    model.echoClockRunning = false
    if dark {
        _ = try? model.controller.paintStroke(PaintStrokeInit(brushId: "glow-paint"), points: [PenPoint(x: 20, y: 60), PenPoint(x: 140, y: 60)])
        _ = try? model.controller.setRoomLight(level: 0)
        _ = try? model.controller.advanceGlow(seconds: 60)
    }
    return model
}

#Preview("Lit room") {
    PaintUvHeatPanel(model: uvHeatPreviewModel(dark: false)).padding().frame(width: 280)
}

#Preview("Dark room") {
    PaintUvHeatPanel(model: uvHeatPreviewModel(dark: true)).padding().frame(width: 280)
}

/// The light for thick paint, thin-film iridescence and metallic paper (`PaintUITables.sliders.light`; not an undo step), movable point light, and Flatten relief for the active layer.
public struct PaintLightPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let pt = model.lighting.point
        let canvas = model.canvas
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Light (thick paint, metallic paper)")
            ForEach(model.lightSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.lightingValue(c.path), range: c.min...c.max, step: c.step, onChange: { model.setLighting(c.path, $0) })
            }
            Toggle("Movable point light", isOn: Binding(
                get: { pt != nil },
                set: { on in
                    if on {
                        model.setPointLight(x: Double(canvas.width) / 2, y: Double(canvas.height) / 2)
                    } else {
                        model.clearPointLight()
                    }
                }
            ))
            if let pt {
                VStack(alignment: .leading, spacing: 6) {
                    GeometryReader { geo in
                        let nx = Swift.max(0, Swift.min(1, pt.x / Swift.max(1, Double(canvas.width))))
                        let ny = Swift.max(0, Swift.min(1, pt.y / Swift.max(1, Double(canvas.height))))
                        ZStack(alignment: .topLeading) {
                            RoundedRectangle(cornerRadius: 6)
                                .fill(Color.black.opacity(0.6))
                                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.35), lineWidth: 1))
                            Circle()
                                .fill(Color(cgColor: cgColor(pt.color)))
                                .overlay(Circle().stroke(Color.white, lineWidth: 1.5))
                                .frame(width: 12, height: 12)
                                .position(x: nx * geo.size.width, y: ny * geo.size.height)
                        }
                        .contentShape(Rectangle())
                        .gesture(
                            DragGesture(minimumDistance: 0).onChanged { g in
                                let rx = Swift.max(0, Swift.min(1, g.location.x / Swift.max(1, geo.size.width)))
                                let ry = Swift.max(0, Swift.min(1, g.location.y / Swift.max(1, geo.size.height)))
                                let nxPt = (rx * Double(canvas.width)).rounded()
                                let nyPt = (ry * Double(canvas.height)).rounded()
                                if pt.x == nxPt && pt.y == nyPt { return }
                                model.setPointLight(x: nxPt, y: nyPt)
                            }
                        )
                    }
                    .frame(height: 88)
                    HexColorPicker(label: "Point colour", hex: pt.color) { model.setPointLight(color: $0) }
                    PaintSliderRow(label: "Point height", value: pt.z, range: 12...1000, step: 2, onChange: { model.setPointLight(z: $0) })
                    PaintSliderRow(label: "Point intensity", value: pt.intensity, range: 0...4, step: 0.05, onChange: { model.setPointLight(intensity: $0) })
                    PaintSliderRow(label: "Point radius", value: pt.radius, range: 16...1024, step: 8, onChange: { model.setPointLight(radius: $0) })
                }
                .padding(6)
                .background(Color.secondary.opacity(0.1), in: RoundedRectangle(cornerRadius: 6))
            }
            Button("Flatten relief") { model.flattenRelief() }
        }
    }
}

@MainActor
private func lightPreviewModel(point: Bool) -> PaintEditorModel {
    let m = try! PaintEditorModel(controller: PaintEditorController(width: 240, height: 180))
    m.echoClockRunning = false
    if point { m.setPointLight(x: 90, y: 60, z: 95, color: "#ffd899", intensity: 1.6, radius: 220) }
    return m
}

#Preview("Point light") {
    PaintLightPanel(model: lightPreviewModel(point: true)).padding().frame(width: 280)
}

// MARK: - Specialty paint

/// How to use the active brush's specialty paint (`SpecialtyGuideCard`): its how-to, the canvas's live status and one-click setups. Nothing for a standard brush.
public struct PaintSpecialtyGuideCard: View {
    let model: PaintEditorModel
    let onOpenSpecialtyPanel: (() -> Void)?
    public init(model: PaintEditorModel, onOpenSpecialtyPanel: (() -> Void)? = nil) {
        self.model = model
        self.onOpenSpecialtyPanel = onOpenSpecialtyPanel
    }

    public var body: some View {
        let guides = model.specialtyGuides
        if !guides.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(guides, id: \.kind) { g in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Text("SPECIALTY").font(.system(size: 9, weight: .semibold)).padding(.horizontal, 4).padding(.vertical, 1).background(Color.indigo, in: RoundedRectangle(cornerRadius: 3)).foregroundStyle(.white)
                            Text(g.title).font(.caption).bold()
                        }
                        Text(g.howToUse).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        Text((g.ready ? "● " : "○ ") + g.status)
                            .font(.caption2)
                            .foregroundStyle(g.ready ? Color.green : Color.orange)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.updatesFrequently)
                        if !g.actions.isEmpty {
                            HStack(spacing: 4) {
                                ForEach(g.actions, id: \.id) { a in
                                    Button(a.label) { model.runSpecialtyAction(a) }.help(a.tool)
                                }
                            }
                            .controlSize(.small)
                        }
                    }
                }
                if let onOpenSpecialtyPanel {
                    Button("Open Specialty panel", action: onOpenSpecialtyPanel).controlSize(.small)
                }
            }
            .padding(8)
            .background(RoundedRectangle(cornerRadius: 8).stroke(Color.indigo.opacity(0.5)))
        }
    }
}

/// Thin-film iridescence and the view tilt (`SpecialtyPanel`'s view tilt section): `PaintUITables.sliders.viewTilt`, Reset tilt and device tilt.
public struct PaintViewTiltPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let tilt = model.viewTilt
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Thin-film iridescence & view tilt")
            Text("Scarab lacquer, Soap film and Pearl glaze shift colour with the viewing angle.").font(.caption2).foregroundStyle(.secondary)
            ForEach(model.viewTiltSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.viewTiltValue(c.path), range: c.min...c.max, step: c.step, onChange: { model.setViewTilt(c.path, $0) })
            }
            Button("Reset tilt") { model.setViewTilt("x", 0); model.setViewTilt("y", 0) }
                .disabled(tilt.x == 0 && tilt.y == 0)
                .controlSize(.small)
            Toggle("Device tilt", isOn: Binding(get: { model.deviceTiltEnabled }, set: { model.deviceTiltEnabled = $0 }))
        }
    }
}

/**
 * The canvas environment for specialty paint (`SpecialtyPanel`): the active brush's guide (or a
 * quick pick of specialty brushes while a standard one is active), the UV blacklight and heat,
 * magnets for ferrofluid, and the view tilt for thin-film iridescence.
 */
public struct PaintSpecialtyPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if model.specialtyGuides.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("The active brush is a standard one. Pick a specialty brush:").font(.caption).foregroundStyle(.secondary)
                    ForEach(model.specialtyPicks, id: \.id) { b in
                        Button(b.name) { model.selectBrush(b.id) }.controlSize(.small)
                    }
                }
            } else {
                PaintSpecialtyGuideCard(model: model)
            }
            PaintUvHeatPanel(model: model)
            VStack(alignment: .leading, spacing: 4) {
                Text("Ferrofluid and Ferro ink pool into liquid magnetic paint that magnets pull into 3D Rosensweig spikes.").font(.caption2).foregroundStyle(.secondary)
                PaintFerroPanel(model: model)
            }
            PaintPortalsPanel(model: model)
            PaintEchoesPanel(model: model)
            PaintGravityPanel(model: model)
            PaintUndeadPanel(model: model)
            PaintShyPanel(model: model)
            PaintInfectionPanel(model: model)
            PaintElasticPanel(model: model)
            PaintColourshiftPanel(model: model)
            PaintViewTiltPanel(model: model)
        }
    }
}

/// Light paint on the active layer: how far and how strongly its light spills, and Clear light (`PaintLayersPanel`'s light row).
public struct PaintLightSpillPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        if let light = model.activeLight, light.hasLight {
            VStack(alignment: .leading, spacing: 8) {
                PanelHeading("Light paint")
                PaintSliderRow(label: "Light spill radius", value: light.radius, range: 0...120, step: 1, unit: "px", onChange: { model.setLightSpill(radius: $0) })
                PaintSliderRow(label: "Light spill strength", value: light.strength, range: 0...2, step: 0.05, onChange: { model.setLightSpill(strength: $0) })
                Button("Clear light") { model.clearLight() }
            }
        }
    }
}

// MARK: - Wet paint

/**
 * Wet media (`WetPanel`): whether paint is wet, Dry now, Pause / Resume, the water overlay,
 * instant dry and Wet paper; the speed and canvas tilt (`sliders.wetSpeed`, `sliders.wetTilt`);
 * the active layer's wet settings (`sliders.wet`) and flow map; and the engine (`wetGpu`: this port
 * runs the CPU engine whichever is chosen).
 */
public struct PaintWetPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let wet = model.wet
        let isWet = wet.isWet()
        let layer = model.wetLayerSettings
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                PanelHeading("Wet paint")
                Spacer()
                Text(isWet ? (wet.paused ? "Wet (paused)" : "Wet") : "Dry").font(.caption).foregroundStyle(isWet ? .blue : .secondary)
                WetStepLabel(model: model)
            }
            HStack(spacing: 4) {
                Button("Dry now") { model.dryNow() }.disabled(wet.wetLayerIds().isEmpty)
                Button(wet.paused ? "Resume" : "Pause") { model.toggleWetPaused() }
                Button("Wet paper") { model.wetPaper() }.disabled(layer == nil)
            }
            Toggle("Show water", isOn: Binding(get: { wet.overlay }, set: { _ in model.toggleWaterOverlay() }))
            Toggle("Instant dry", isOn: Binding(get: { wet.instantDry }, set: { _ in model.toggleInstantDry() })).help("Each wet stroke dries as soon as it ends")
            let s = model.wetSpeedSlider
            PaintSliderRow(label: s.label, value: wet.speed, range: s.min...s.max, step: s.step, onChange: { model.setWetSpeed($0) })
            ForEach(model.wetTiltSliders, id: \.path) { c in
                PaintSliderRow(label: c.label, value: model.tiltValue(c.path), range: c.min...c.max, step: c.step, onCommit: { model.setTilt(c.path, $0) })
            }
            if let layer {
                PanelHeading("This layer")
                ForEach(model.wetSliders, id: \.path) { c in
                    PaintSliderRow(label: c.label, value: model.wetParam(c.path), range: c.min...c.max, step: c.step, onCommit: { model.setWetParam(c.path, $0) })
                }
                Picker("Flow map", selection: Binding(get: { layer.flow.kind }, set: { model.setFlowKind($0) })) {
                    ForEach(WET_FLOW_LABELS, id: \.kind) { Text($0.label).tag($0.kind) }
                }
                if layer.flow.kind != "none" {
                    PaintSliderRow(label: "Flow strength", value: layer.flow.strength, range: 0...1, step: 0.01, onCommit: { model.setFlowStrength($0) })
                }
                let lp = model.livePatterns
                Picker("Live patterns", selection: Binding(get: { lp?.pattern ?? "none" }, set: { model.setLivePatternKind($0) })) {
                    ForEach(WET_LIVE_PATTERN_LABELS, id: \.kind) { Text($0.label).tag($0.kind) }
                }
                if let lp {
                    ForEach(model.livePatternSliders, id: \.path) { c in
                        PaintSliderRow(label: c.label, value: model.livePatternParam(c.path), range: c.min...c.max, step: c.step, onCommit: { model.setLivePatternParam(c.path, $0) })
                    }
                    HStack(spacing: 4) {
                        HexColorPicker(label: "2nd colour", hex: lp.secondColor ?? "#2563eb", onChange: { model.setLivePatternSecondColor($0) })
                        if lp.secondColor != nil {
                            Button("Clear") { model.setLivePatternSecondColor(nil) }
                        }
                        Spacer()
                        Button("Seed") { model.seedLivePattern() }
                    }
                }
            }
            Picker("Engine", selection: Binding(get: { wet.gpuMode }, set: { model.setWetEngine($0) })) {
                ForEach(model.wetGpuOptions, id: \.value) { Text($0.label).tag($0.value) }
            }
            Text(model.wetEngineSummary).font(.caption2).foregroundStyle(.secondary)
        }
    }
}

private struct WetStepLabel: View {
    let model: PaintEditorModel
    var body: some View {
        Text("step \(model.wetClock)").font(.caption2).foregroundStyle(.secondary).monospacedDigit()
    }
}

// MARK: - Layers

/**
 * The layer stack, top first: visibility, names, the active layer's opacity (one undo step on
 * release), blend mode (`PaintUITables.blendMenu`), locks and clipping; new layer, group or
 * stroke layer, duplicate, move up / down, merge down and delete (`PaintLayersPanel`).
 */
public struct PaintLayersPanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let layers = model.layers
        let active = layers.first(where: \.active)
        // Layers whose light / dark paint the colour scheme can't (or can't yet) show in its side.
        let schemeLayers: [PaintColorSchemeLayer] = model.colorSchemeView.layers
        let scheme: [String: PaintColorSchemeLayer] = Dictionary(schemeLayers.map { (v: PaintColorSchemeLayer) -> (String, PaintColorSchemeLayer) in (v.layerId, v) }, uniquingKeysWith: { (a: PaintColorSchemeLayer, _: PaintColorSchemeLayer) -> PaintColorSchemeLayer in a })
        VStack(alignment: .leading, spacing: 8) {
            PanelHeading("Layers")
            HStack(spacing: 4) {
                Menu("New") {
                    Button("Layer") { model.addLayer() }
                    Button("Group") { model.addLayer(type: "group") }
                    Button("Stroke layer") { model.addLayer(type: "strokes") }.help("A layer whose strokes stay editable")
                }
                .fixedSize()
                Button("Duplicate") { model.duplicateLayer() }.disabled(active == nil)
                Button { model.moveLayer(1) } label: { Image(systemName: "arrow.up") }.disabled(active == nil).accessibilityLabel("Move layer up")
                Button { model.moveLayer(-1) } label: { Image(systemName: "arrow.down") }.disabled(active == nil).accessibilityLabel("Move layer down")
                Button("Merge down") { model.mergeDown() }.disabled(active == nil)
                Button { model.removeLayer() } label: { Image(systemName: "trash") }.disabled(active == nil || layers.count < 2).accessibilityLabel("Delete layer")
            }
            .controlSize(.small)
            VStack(spacing: 2) {
                ForEach(layers, id: \.id) { l in
                    HStack(spacing: 6) {
                        Button { model.toggleVisible(l) } label: { Image(systemName: l.visible ? "eye" : "eye.slash") }
                            .buttonStyle(.plain)
                            .accessibilityLabel(l.visible ? "Hide \(l.name)" : "Show \(l.name)")
                        if l.type == "group" { Image(systemName: "folder") }
                        if l.liveStrokes != nil { Image(systemName: "scribble").help("Stroke layer: \(l.liveStrokes!) editable strokes") }
                        Text(l.name).lineLimit(1)
                        if l.temporary == true {
                            Text("Temporary").font(.caption2).foregroundStyle(.secondary)
                        }
                        if let mark = scheme[l.id] { PaintLayerSchemeMark(view: mark) }
                        Spacer()
                        if l.locks["pixels"] == .bool(true) || l.locks["all"] == .bool(true) { Image(systemName: "lock.fill").help("Locked") }
                    }
                    .padding(.vertical, 3)
                    .padding(.horizontal, 6)
                    .padding(.leading, CGFloat(l.depth) * 12)
                    .background(RoundedRectangle(cornerRadius: 4).fill(l.active ? Color.accentColor.opacity(0.25) : .clear))
                    .contentShape(Rectangle())
                    .onTapGesture { model.setActiveLayer(l.id) }
                    .accessibilityAddTraits(l.active ? .isSelected : [])
                }
            }
            if let a = active {
                PaintSliderRow(label: "Opacity", value: a.opacity, range: 0...1, step: 0.01, displayScale: 100, unit: "%", onCommit: { v in model.updateLayer(a.id, ["opacity": .number(v)]) })
                BlendMenuPicker(label: "Blend", groups: model.tables.blendMenu, value: a.blend, passThrough: a.type == "group") { model.updateLayer(a.id, ["blend": .string($0)]) }
                HStack(spacing: 4) {
                    ForEach(["pixels", "transparency"], id: \.self) { k in
                        Toggle(k == "pixels" ? "Lock pixels" : "Lock transparency", isOn: Binding(get: { a.locks[k] == .bool(true) }, set: { on in model.updateLayer(a.id, ["locks": [k: .bool(on)]]) })).toggleStyle(.button)
                    }
                    Toggle("Clip", isOn: Binding(get: { a.clipped }, set: { model.updateLayer(a.id, ["clipped": .bool($0)]) })).toggleStyle(.button)
                }
                .controlSize(.small)
            }
        }
    }
}

/**
 * A layer's mark in the layers panel for its light / dark paint (`PaintLayersPanel` in React and
 * Svelte): ◐ when it keeps its colours (pixels the stroke log doesn't have; the reason as help),
 * ⟳ while the colour scheme's replay is repainting it. Nothing otherwise.
 */
struct PaintLayerSchemeMark: View {
    let view: PaintColorSchemeLayer

    var body: some View {
        if view.view == "kept" {
            Text("◐").help(view.reason ?? "").accessibilityLabel("Keeps its colours")
        } else if view.state == "building" {
            Text("⟳").help("Repainting this layer's light / dark paint for the colour scheme").accessibilityLabel("Updating for the colour scheme")
        }
    }
}

/**
 * The active layer's editable strokes: a stroke layer's strokes, or a pixel layer's strokes since it
 * was last flattened (#902). Pick one (here or with the Select stroke tool) to change its brush, the
 * sliders of `PaintUITables.sliders.stroke`, its colour or seed, move it up or down, or delete it;
 * or rasterize a stroke layer. Shows nothing for a layer without any (`StrokePanel`).
 */
public struct PaintStrokePanel: View {
    let model: PaintEditorModel
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let strokeLayer = model.liveStrokes != nil
        if let strokes = model.editableStrokes, strokeLayer || !strokes.isEmpty {
            let index = strokes.firstIndex { $0.id == model.selectedStroke }
            let sel = index.map { strokes[$0] }
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    PanelHeading("\(strokeLayer ? "Strokes" : "Editable strokes") (\(strokes.count))")
                        .help(strokeLayer ? "" : "Strokes painted on this layer since it was last flattened (by wet paint, a smudge, a fill or a filter)")
                    Spacer()
                    if strokeLayer { Button("Rasterize") { model.rasterizeStrokes() }.controlSize(.small) }
                }
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(18), spacing: 4), count: 10), alignment: .leading, spacing: 4) {
                    ForEach(Array(strokes.enumerated()), id: \.element.id) { i, s in
                        Button { model.selectedStroke = s.id } label: {
                            RoundedRectangle(cornerRadius: 3).fill(Color(hex: s.color)).frame(width: 18, height: 18)
                                .overlay(RoundedRectangle(cornerRadius: 3).stroke(s.id == model.selectedStroke ? Color.accentColor : .secondary, lineWidth: s.id == model.selectedStroke ? 2 : 1))
                        }
                        .buttonStyle(.plain)
                        .help("\(i + 1). \(s.brush.name) (\(s.id))")
                    }
                }
                if let sel, let index {
                    Picker("Brush", selection: Binding(get: { sel.brush.id }, set: { model.updateSelectedStroke(brushId: $0) })) {
                        let brushes = model.brushes
                        if !brushes.contains(where: { $0.id == sel.brush.id }) { Text(sel.brush.name).tag(sel.brush.id) }
                        ForEach(brushes, id: \.id) { b in Text(b.name).tag(b.id) }
                    }
                    ForEach(model.tables.sliders.stroke, id: \.path) { c in
                        PaintSliderRow(label: c.label, value: strokeSliderValue(sel.brush, c.path), range: c.min...c.max, step: c.step, onCommit: { v in model.updateSelectedStroke(brushChanges: patchPath([:], c.path, .number(v))) })
                    }
                    HexColorPicker(label: "Stroke colour", hex: sel.color) { model.updateSelectedStroke(color: $0) }
                    HStack(spacing: 4) {
                        Button("New seed") { model.updateSelectedStroke(seed: Double((sel.seed + 1) % 2_147_483_647)) }
                        Button { model.reorderSelectedStroke(index + 1) } label: { Image(systemName: "arrow.up") }.disabled(index == strokes.count - 1).accessibilityLabel("Move stroke up")
                        Button { model.reorderSelectedStroke(index - 1) } label: { Image(systemName: "arrow.down") }.disabled(index == 0).accessibilityLabel("Move stroke down")
                        Button("Delete") { model.removeSelectedStroke() }
                    }
                    .controlSize(.small)
                }
            }
        }
    }
}

/// A model whose active layer has strokes painted on it: a pixel layer's editable strokes, or a stroke layer's (`strokeLayer`).
@MainActor
private func strokePanelPreviewModel(strokeLayer: Bool) -> PaintEditorModel {
    let model = try! PaintEditorModel(controller: PaintEditorController(width: 160, height: 120))
    let c = model.controller
    if strokeLayer { _ = try? c.addLayer(type: "strokes") }
    let colors = ["#2563eb", "#dc2626", "#16a34a"]
    for (i, color) in colors.enumerated() {
        let y = Double(30 + i * 30)
        _ = try? c.paintStroke(PaintStrokeInit(color: color, brushId: "ink-pen", seed: i + 1), points: [PenPoint(x: 20, y: y, pressure: 0.5), PenPoint(x: 80, y: y + 10, pressure: 0.9), PenPoint(x: 140, y: y, pressure: 0.6)])
    }
    model.selectedStroke = c.editableStrokes()?.last?.id
    return model
}

#Preview("Pixel layer: editable strokes") {
    PaintStrokePanel(model: strokePanelPreviewModel(strokeLayer: false)).padding().frame(width: 280)
}

#Preview("Stroke layer") {
    PaintStrokePanel(model: strokePanelPreviewModel(strokeLayer: true)).padding().frame(width: 280)
}

// MARK: - Layer styles

/**
 * The active layer's layer styles: the master switch, each style (on / off, remove), a menu of
 * the kinds in `PaintUITables.layerEffects` to add, and the picked style's controls
 * (`layerEffectControls`, the generator of the table's rows; each change one undo step).
 */
public struct PaintEffectsPanel: View {
    let model: PaintEditorModel
    let showsHeading: Bool
    /// `showsHeading: false` leaves out the "Layer styles" heading, for hosts that title the panel themselves.
    public init(model: PaintEditorModel, showsHeading: Bool = true) {
        self.model = model
        self.showsHeading = showsHeading
    }

    public var body: some View {
        if let layer = model.activeLayer {
            let fx = model.layerEffects ?? LayerEffects(enabled: true, items: [])
            let styled = layer.type == "pixel" || layer.type == "group"
            VStack(alignment: .leading, spacing: 8) {
                if showsHeading { PanelHeading("Layer styles") }
                if fx.items.isEmpty {
                    Text(styled ? "No styles on this layer yet." : "Styles go on pixel layers and groups.").font(.caption).foregroundStyle(.secondary)
                } else {
                    Toggle("Show styles", isOn: Binding(get: { fx.enabled }, set: { model.setEffectsEnabled($0) }))
                        .font(.caption)
                        .help("Turn all of this layer's styles on or off")
                }
                ForEach(fx.items, id: \.id) { e in
                    HStack(spacing: 10) {
                        Toggle(layerEffectLabel(e.kind), isOn: Binding(get: { e.enabled }, set: { model.setEffectControl(e, "enabled", .bool($0)) }))
                        Button { model.selectedEffect = model.selectedEffect == e.id ? nil : e.id } label: { Image(systemName: "slider.horizontal.3") }
                            .buttonStyle(.plain)
                            .foregroundStyle(model.selectedEffect == e.id ? Color.accentColor : Color.primary)
                            .accessibilityLabel("Edit \(layerEffectLabel(e.kind))")
                        Button { model.removeEffect(e.id) } label: { Image(systemName: "minus.circle") }.buttonStyle(.plain).accessibilityLabel("Remove \(layerEffectLabel(e.kind))")
                    }
                    .font(.caption)
                    if model.selectedEffect == e.id { EffectControlsView(model: model, effect: e) }
                }
                Menu {
                    ForEach(model.tables.layerEffects, id: \.kind) { e in Button(e.label) { model.addEffect(e.kind) } }
                } label: {
                    Label("Add style", systemImage: "plus")
                }
                .font(.subheadline)
                .disabled(!styled)
            }
        }
    }
}

/// The controls of one layer style.
struct EffectControlsView: View {
    let model: PaintEditorModel
    let effect: LayerEffect

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(layerEffectControls(effect).enumerated()), id: \.offset) { _, c in
                switch c {
                case let .range(key, label, min, max, step, value, percent, unit):
                    PaintSliderRow(label: label, value: value, range: min...max, step: step, displayScale: percent ? 100 : 1, unit: unit ?? "", onCommit: { model.setEffectControl(effect, key, .number($0)) })
                case let .color(key, label, value):
                    HexColorPicker(label: label, hex: value) { model.setEffectControl(effect, key, .string($0)) }
                case let .checkbox(key, label, value):
                    Toggle(label, isOn: Binding(get: { value }, set: { model.setEffectControl(effect, key, .bool($0)) }))
                case let .select(key, label, value, options):
                    PaintPickerRow(label: label, options: options.map { PaintPickerOption(value: $0.value, label: $0.label) }, selection: Binding(get: { value }, set: { model.setEffectControl(effect, key, .string($0)) }))
                }
            }
        }
        .padding(.leading, 8)
        .font(.caption)
    }
}
