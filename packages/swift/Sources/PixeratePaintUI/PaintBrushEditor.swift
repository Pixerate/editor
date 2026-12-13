import PixerateCore
import PixeratePaint
import SwiftUI
import UniformTypeIdentifiers
#if os(iOS)
import PhotosUI
#endif

// MARK: - Model

/// Where a picked image goes on the brush: its tip (a stamp tip laying it) or its grain.
public enum BrushImageRole: String, Sendable {
    case tip, grain
}

extension PaintEditorModel {
    /// The active brush as facets (`getBrushSpec`).
    public var brushSpec: Brush? { track(); return controller.getBrushSpec() }

    /// What the preview stroke depends on: it redraws when any of these change.
    struct BrushPreviewKey: Equatable {
        var spec: Brush?
        var paper: PaperSettings
        var color: String
    }

    var brushPreviewKey: BrushPreviewKey { BrushPreviewKey(spec: brushSpec, paper: paper, color: brushPreviewColor) }

    /// The preview's colour, as the TypeScript brush panel picks it: the brush's own default colour
    /// when it has one (hex), else the paint colour.
    var brushPreviewColor: String {
        if let own = brushSpec?["colour"]?.objectValue?["default"]?.stringValue, own.range(of: "^#[0-9a-fA-F]{6}", options: .regularExpression) != nil {
            return String(own.prefix(7)).lowercased()
        }
        return color
    }

    /// Renders the active brush's preview stroke (240 × 64, on the paper) off the main thread.
    func renderBrushPreview() async -> CGImage? {
        let job = controller.brushPreviewJob(width: 240, height: 64, color: brushPreviewColor)
        guard let img = try? await Task.detached(priority: .userInitiated, operation: job).value else { return nil }
        return brushPreviewImage(img.width, img.height, img.data)
    }

    /// The library's image sources, offered as stamps and grain.
    var brushEditorSources: [(id: String, name: String)] { controller.brushLibrary.listSources().map { (id: $0.id, name: $0.name) } }

    /// The brush editor's sections for the active brush on the paint host (`brushEditorSections`).
    public var brushEditorSectionList: [BrushEditorSection] {
        guard let spec = brushSpec else { return [] }
        return brushEditorSections(spec, PAINT_PROFILE, sources: brushEditorSources)
    }

    /// What the active brush has that the paint editor can't use (`brushEditorScope`).
    public var brushEditorScopeNote: String? {
        guard let spec = brushSpec else { return nil }
        return brushEditorScope(spec, PAINT_PROFILE).note
    }

    /**
     * Applies one brush editor control (`setBrushEditorValue`, then `setBrushSpec`): editor state,
     * not an undo step, as in TypeScript. `nil` clears the value. Returns the problems the brush's
     * normalisation reported (values clamped, facets dropped), also set as `error`.
     */
    @discardableResult
    public func setBrushEditorValue(_ path: String, _ value: JSONValue?) -> [String] {
        guard let spec = controller.getBrushSpec() else { return [] }
        let edit = PixeratePaint.setBrushEditorValue(spec, path, value)
        guard let applied = attempt({ try controller.setBrushSpec(edit.brush) }) else { return edit.problems }
        let problems = edit.problems + applied.problems
        if !problems.isEmpty { error = problems.joined(separator: " ") }
        return problems
    }

    /**
     * Adds a picked image to the library and makes it the active brush's tip or grain (the brush
     * editor's "Add image tip…" / "Add grain image…": `addBrushSource`, then `withBrushSource` and
     * `setBrushSpec`). Editor state, not an undo step. Returns the source's `source:<id>` ref, or nil
     * when the image can't be used: the reason is set as `error` and the brush is left as it was.
     * What the brush's normalisation changed is also set as `error`.
     */
    @discardableResult
    public func addBrushImage(_ data: Data, fileName: String? = nil, as role: BrushImageRole) -> String? {
        guard let spec = controller.getBrushSpec() else { return nil }
        error = nil
        do {
            let added = try addBrushSource(controller.brushLibrary, imageData: data, fileName: fileName)
            let edit = withBrushSource(spec, added.ref, as: role.rawValue)
            let applied = try controller.setBrushSpec(edit.brush)
            let problems = added.result.problems + edit.problems + applied.problems
            if !problems.isEmpty { error = problems.joined(separator: " ") }
            return added.ref
        } catch {
            self.error = (error as? LocalizedError)?.errorDescription ?? "\(error)"
            return nil
        }
    }

    /// `addBrushImage` from a picked file (read inside its security scope).
    @discardableResult
    public func addBrushImage(at url: URL, as role: BrushImageRole) -> String? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let data: Data
        do { data = try Data(contentsOf: url) } catch {
            self.error = "The file \"\(url.lastPathComponent)\" could not be read (\(error.localizedDescription))."
            return nil
        }
        return addBrushImage(data, fileName: url.lastPathComponent, as: role)
    }

    /// Saves the active brush to the library as a new brush called `name`, then paints with it.
    @discardableResult
    public func saveBrushAs(_ name: String) -> String? {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, var spec = controller.getBrushSpec() else { return nil }
        let id = brushIdFromName(trimmed)
        spec["id"] = .string(id)
        spec["name"] = .string(trimmed)
        return attempt {
            let saved = try controller.brushLibrary.save(.object(spec), overwrite: true)
            let savedId = saved.brush["id"]?.stringValue ?? id
            _ = try controller.setBrushFacets([:], id: savedId)
            return savedId
        } ?? nil
    }
}

/// A library id from a brush name: lower case, words joined by `-` (`brushIdFromName`).
func brushIdFromName(_ name: String) -> String {
    var out = ""
    var dash = false
    for ch in name.lowercased() {
        if ch.isASCII && (ch.isLetter || ch.isNumber) {
            if dash && !out.isEmpty { out.append("-") }
            out.append(ch)
            dash = false
        } else { dash = true }
    }
    return out.isEmpty ? "brush" : String(out.prefix(60))
}

/// Straight-alpha RGBA pixels as an image.
func brushPreviewImage(_ width: Int, _ height: Int, _ data: [UInt8]) -> CGImage? {
    guard width > 0, height > 0, data.count >= width * height * 4,
          let provider = CGDataProvider(data: Data(data) as CFData),
          let space = CGColorSpace(name: CGColorSpace.sRGB)
    else { return nil }
    return CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
                   bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
}

// MARK: - View

/// The preview stroke, 4:1 as the TypeScript editor shows it, with a placeholder while the first one renders.
struct BrushPreviewStroke: View {
    let image: CGImage?

    var body: some View {
        Group {
            if let image {
                Image(decorative: image, scale: 1).resizable().interpolation(.high)
            } else {
                Rectangle().fill(.quaternary).overlay(ProgressView().controlSize(.small))
            }
        }
        .aspectRatio(4, contentMode: .fit)
        .frame(maxWidth: .infinity)
        .clipShape(RoundedRectangle(cornerRadius: 4))
        .accessibilityElement()
        .accessibilityLabel("Brush preview")
        .accessibilityAddTraits(.isImage)
    }
}

/**
 * Edits the active brush by its facets (`BrushEditor`): Medium, Shape, Tip grain, Marks, Feel,
 * Behaviour, Light, Specialty (each specialty paint an opt-in toggle, with how to use it once it
 * is on), Motion and Colour, from `brushEditorSections`, so every facet the TypeScript editor
 * shows gets its control here too, under a live preview stroke of the brush as edited. Each change
 * is editor state, not an undo step. "Save as" keeps the edited brush in the library.
 */
public struct PaintBrushEditor: View {
    let model: PaintEditorModel
    @State private var saveName = ""
    @State private var preview: CGImage?
    public init(model: PaintEditorModel) { self.model = model }

    public var body: some View {
        let sections = model.brushEditorSectionList
        VStack(alignment: .leading, spacing: 10) {
            BrushPreviewStroke(image: preview)
                // Redrawn after each edit, once a slider drag pauses; a newer edit cancels an older render.
                .task(id: model.brushPreviewKey) {
                    if preview != nil { try? await Task.sleep(for: .milliseconds(120)) }
                    guard !Task.isCancelled else { return }
                    let image = await model.renderBrushPreview()
                    if !Task.isCancelled { preview = image }
                }
            ForEach(sections) { section in
                VStack(alignment: .leading, spacing: 6) {
                    PanelHeading(section.title)
                    ForEach(section.controls) { control in
                        BrushEditorControlRow(control: control) { model.setBrushEditorValue(control.path, $0) }
                        if control.path == "tip.stamps" { BrushAddImageButton(label: "Add image tip…", role: .tip, model: model) }
                        if control.path == "tip.grain.source" { BrushAddImageButton(label: "Add grain image…", role: .grain, model: model) }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(section.title)
            }
            if let note = model.brushEditorScopeNote {
                Text(note).font(.caption2).foregroundStyle(.secondary)
            }
            HStack(spacing: 6) {
                TextField("New brush name", text: $saveName).textFieldStyle(.roundedBorder).font(.caption)
                Button("Save brush") {
                    if model.saveBrushAs(saveName) != nil { saveName = "" }
                }
                .disabled(saveName.trimmingCharacters(in: .whitespaces).isEmpty)
                .font(.caption)
            }
        }
    }
}

/**
 * "Add image tip…" / "Add grain image…": picks an image file (and, on iOS, a photo), adds it to the
 * library as a source and applies it to the active brush (`addBrushImage`). A failure shows in the
 * editor's error and leaves the brush as it was.
 */
struct BrushAddImageButton: View {
    let label: String
    let role: BrushImageRole
    let model: PaintEditorModel
    @State private var importing = false
    #if os(iOS)
    @State private var photo: PhotosPickerItem?
    #endif

    var body: some View {
        HStack(spacing: 8) {
            Button(label) { importing = true }
                .fileImporter(isPresented: $importing, allowedContentTypes: [.image]) { result in
                    switch result {
                    case let .success(url): model.addBrushImage(at: url, as: role)
                    case let .failure(error): model.error = "The image could not be opened (\(error.localizedDescription))."
                    }
                }
            #if os(iOS)
            PhotosPicker(selection: $photo, matching: .images) { Text("Photos…") }
                .onChange(of: photo) { _, item in
                    guard let item else { return }
                    photo = nil
                    Task {
                        do {
                            if let data = try await item.loadTransferable(type: Data.self) { model.addBrushImage(data, fileName: nil, as: role) }
                            else { model.error = "The photo could not be read." }
                        } catch { model.error = "The photo could not be read (\(error.localizedDescription))." }
                    }
                }
            #endif
        }
        .buttonStyle(.borderless)
        .font(.caption)
        .accessibilityLabel(label)
    }
}

/// One brush editor control, drawn by its kind.
struct BrushEditorControlRow: View {
    let control: BrushEditorControl
    let set: (JSONValue?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            input
            if let hint = control.hint { Text(hint).font(.caption2).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            if let note = control.note { Text(note).font(.caption2).foregroundStyle(.orange).fixedSize(horizontal: false, vertical: true) }
        }
        .font(.caption)
    }

    @ViewBuilder private var input: some View {
        switch control.input {
        case let .slider(min, max, step, value):
            PaintSliderRow(label: control.label, value: value, range: min...Swift.max(min, max), step: step) { set(.number($0)) }
                .accessibilityLabel(control.ariaLabel)
        case let .choice(options, value):
            PaintPickerRow(label: control.label, options: options.map { PaintPickerOption(value: $0.value, label: $0.label) }, selection: Binding(get: { value }, set: { set(.string($0)) }))
                .accessibilityLabel(control.ariaLabel)
        case let .toggle(value):
            Toggle(control.label, isOn: Binding(get: { value }, set: { set(.bool($0)) }))
                .accessibilityLabel(control.ariaLabel)
        case let .text(value, placeholder):
            HStack {
                Text(control.label).foregroundStyle(.secondary)
                BrushEditorTextField(value: value, placeholder: placeholder ?? "") { set($0.isEmpty ? nil : .string($0)) }
                    .accessibilityLabel(control.ariaLabel)
            }
        case let .colour(value, dark, gradient):
            HStack(spacing: 8) {
                HexColorPicker(label: control.label, hex: value ?? "#000000") { set(.string($0)) }
                    .accessibilityLabel(control.ariaLabel)
                if let dark { Circle().fill(Color(hex: dark)).frame(width: 14, height: 14).help("Dark side \(dark)") }
                if gradient { Text("Gradient").foregroundStyle(.secondary) }
                if value != nil && !gradient { Button("Clear") { set(nil) }.buttonStyle(.borderless) }
            }
        case let .palette(value, max):
            BrushPaletteRow(label: control.label, entries: value, max: max, set: set)
                .accessibilityLabel(control.ariaLabel)
        case let .stamps(value, max, options):
            BrushStampsRow(label: control.label, selected: value, max: max, options: options) { set(.array($0.map { .string($0) })) }
                .accessibilityLabel(control.ariaLabel)
        }
    }
}

/// A text field that applies its value when editing ends.
private struct BrushEditorTextField: View {
    let value: String
    let placeholder: String
    let commit: (String) -> Void
    @State private var draft: String?

    var body: some View {
        TextField(placeholder, text: Binding(get: { draft ?? value }, set: { draft = $0 }))
            .textFieldStyle(.roundedBorder)
            .onSubmit { if let d = draft { commit(d); draft = nil } }
    }
}

/// The brush's suggested colours: tap one to remove it, or add the colour picked in the well.
private struct BrushPaletteRow: View {
    let label: String
    let entries: [BrushPaletteEntry]
    let max: Int
    let set: (JSONValue?) -> Void
    @State private var adding = "#336699"

    private func json(_ e: BrushPaletteEntry) -> JSONValue {
        switch e {
        case let .solid(hex): return .string(hex)
        case let .dual(light, dark): return .object(["light": .string(light), "dark": .string(dark)])
        }
    }

    private func light(_ e: BrushPaletteEntry) -> String {
        switch e {
        case let .solid(hex): return hex
        case let .dual(light, _): return light
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).foregroundStyle(.secondary)
            HStack(spacing: 4) {
                ForEach(Array(entries.enumerated()), id: \.offset) { i, e in
                    Button {
                        var next = entries
                        next.remove(at: i)
                        set(next.isEmpty ? nil : .array(next.map(json)))
                    } label: {
                        RoundedRectangle(cornerRadius: 3).fill(Color(hex: light(e))).frame(width: 16, height: 16)
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(.secondary.opacity(0.5)))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Remove \(light(e))")
                }
                if entries.count < max {
                    HexColorPicker(label: "", hex: adding) { adding = $0 }.labelsHidden().frame(width: 28)
                    Button("Add") { set(.array(entries.map(json) + [.string(adding)])) }.buttonStyle(.borderless)
                }
            }
        }
    }
}

/// Stamp tips to paint with, up to `max`, picked from the editor's stamps and image sources.
private struct BrushStampsRow: View {
    let label: String
    let selected: [String]
    let max: Int
    let options: [BrushEditorOption]
    let set: ([String]) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(label) (\(selected.count) of \(max))").foregroundStyle(.secondary)
            FlowChips(options: options, selected: selected) { value in
                if let i = selected.firstIndex(of: value) {
                    var next = selected
                    next.remove(at: i)
                    set(next)
                } else if selected.count < max {
                    set(selected + [value])
                }
            }
        }
    }
}

/// Toggle chips in rows.
private struct FlowChips: View {
    let options: [BrushEditorOption]
    let selected: [String]
    let toggle: (String) -> Void

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 64), spacing: 4)], alignment: .leading, spacing: 4) {
            ForEach(options, id: \.value) { o in
                let on = selected.contains(o.value)
                Button { toggle(o.value) } label: {
                    Text(o.label).lineLimit(1).padding(.horizontal, 6).padding(.vertical, 2)
                        .background(RoundedRectangle(cornerRadius: 4).fill(on ? Color.accentColor.opacity(0.25) : Color.secondary.opacity(0.1)))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}

#if DEBUG
@MainActor
private func brushEditorPreviewModel(_ brushId: String) -> PaintEditorModel {
    let model = paintPreviewModel()
    model.selectBrush(brushId)
    return model
}

#Preview("Ink pen") {
    ScrollView { PaintBrushEditor(model: brushEditorPreviewModel("ink-pen")).padding() }.frame(width: 300, height: 640)
}

#Preview("Glitter on") {
    ScrollView { PaintBrushEditor(model: brushEditorPreviewModel("gold-glitter")).padding() }.frame(width: 300, height: 640)
}

#Preview("Velvet") {
    ScrollView { PaintBrushEditor(model: brushEditorPreviewModel("velvet")).padding() }.frame(width: 300, height: 640)
}

#Preview("Add image buttons") {
    let model = brushEditorPreviewModel("ink-pen")
    VStack(alignment: .leading, spacing: 8) {
        BrushAddImageButton(label: "Add image tip…", role: .tip, model: model)
        BrushAddImageButton(label: "Add grain image…", role: .grain, model: model)
    }
    .padding()
}

#Preview("Eraser tool") {
    ScrollView { PaintBrushEditor(model: brushEditorPreviewModel("time-eraser")).padding() }.frame(width: 300, height: 640)
}
#endif
