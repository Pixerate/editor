import PixerateCore
import PixerateRaster

/**
 * The brush editor as data (the port of `brushes/ui.ts`): `brushEditorSections` lists a brush's
 * facets as ordered sections of controls (Medium, Shape, Marks, Feel, Behaviour, Light, Specialty,
 * Motion, Colour), each control a facet path with its value, range and label, leaving out what the
 * host profile can't render. `brushEditorScope` names what it leaves out; `setBrushEditorValue`
 * applies one control's change.
 *
 * Sliders reuse the paint editor's tables (`BRUSH_SLIDERS`, `brushEngineControls`), mapped from
 * engine paths to facet paths through `BRUSH_FIELDS`, so the panels and the editor agree.
 */

/// Tip grain patterns: the paper grain patterns but `smooth` (`brushes/schema.ts`).
public let TIP_GRAIN_PATTERNS: [String] = GRAIN_PATTERNS.filter { $0 != "smooth" }
/// How tip grain moves (`brushes/types.ts`).
public let BRUSH_GRAIN_MODES = ["moving", "texturised"]
/// Flips of stamp and image dabs (`brushes/types.ts`).
public let BRUSH_FLIPS = DAB_FLIPS

/// `isDualColor`: an object with string `light` and `dark`.
func isDualColor(_ v: JSONValue?) -> Bool {
    guard let o = v?.objectValue else { return false }
    return o["light"]?.stringValue != nil && o["dark"]?.stringValue != nil
}

// MARK: - Types

/// One entry of a choice or stamp list.
public struct BrushEditorOption: Equatable, Hashable, Sendable {
    public var value: String
    public var label: String
    public init(value: String, label: String) {
        self.value = value
        self.label = label
    }

    public var json: JSONValue { ["value": .string(value), "label": .string(label)] }
}

/// A suggested colour of a palette control: solid (#rrggbb) or a light / dark pair.
public enum BrushPaletteEntry: Equatable, Hashable, Sendable {
    case solid(String)
    case dual(light: String, dark: String)

    public var json: JSONValue {
        switch self {
        case let .solid(hex): return .string(hex)
        case let .dual(light, dark): return ["light": .string(light), "dark": .string(dark)]
        }
    }
}

/// What a control edits and its current value, by kind.
public enum BrushEditorInput: Equatable, Sendable {
    case slider(min: Double, max: Double, step: Double, value: Double)
    case choice(options: [BrushEditorOption], value: String)
    case toggle(value: Bool)
    case text(value: String, placeholder: String?)
    /// A solid colour (#rrggbb, its light side when `dark` is set), or nil when there is none (or
    /// the default is a gradient or effect: `gradient` says so). `dark`: the dark side of a light /
    /// dark pair, nil for one colour in both schemes.
    case colour(value: String?, dark: String?, gradient: Bool)
    /// Suggested colours; gradient and effect entries are left out.
    case palette(value: [BrushPaletteEntry], max: Int)
    /// Stamp refs (`editor:star`, `source:<id>`…): `options` are the editor's stamps and the image
    /// sources the host passed; hosts may offer more refs.
    case stamps(value: [String], max: Int, options: [BrushEditorOption])

    /// `slider`, `choice`, `toggle`, `text`, `colour`, `palette` or `stamps`.
    public var kind: String {
        switch self {
        case .slider: return "slider"
        case .choice: return "choice"
        case .toggle: return "toggle"
        case .text: return "text"
        case .colour: return "colour"
        case .palette: return "palette"
        case .stamps: return "stamps"
        }
    }
}

/// One control of the brush editor.
public struct BrushEditorControl: Equatable, Sendable, Identifiable {
    /// Facet path the control sets (`tip.size`, `behaviour.exchange.pickup`…).
    public var path: String
    public var label: String
    /// Accessible name (stable across hosts, for tests and assistive tech).
    public var ariaLabel: String
    /// Set when the host paints without this setting (its profile ignores it).
    public var note: String?
    /// Usage guidance shown under the control (how to paint with a specialty that is on). Not a warning, unlike `note`.
    public var hint: String?
    /// The kind of control, with its range, options and value.
    public var input: BrushEditorInput

    public init(path: String, label: String, ariaLabel: String, note: String? = nil, hint: String? = nil, input: BrushEditorInput) {
        self.path = path
        self.label = label
        self.ariaLabel = ariaLabel
        self.note = note
        self.hint = hint
        self.input = input
    }

    public var id: String { path }
    /// `slider`, `choice`, `toggle`, `text`, `colour`, `palette` or `stamps`.
    public var kind: String { input.kind }

    /// The control's value as `setBrushEditorValue` takes it.
    public var value: JSONValue {
        switch input {
        case let .slider(_, _, _, v): return .number(v)
        case let .choice(_, v): return .string(v)
        case let .toggle(v): return .bool(v)
        case let .text(v, _): return .string(v)
        case let .colour(v, dark, _):
            guard let v else { return .null }
            return dark.map { ["light": .string(v), "dark": .string($0)] } ?? .string(v)
        case let .palette(v, _): return .array(v.map(\.json))
        case let .stamps(v, _, _): return .array(v.map { .string($0) })
        }
    }

    /// The control as the TypeScript core writes it (same keys, order and omissions).
    public var json: JSONObject {
        var o: JSONObject = ["kind": .string(kind), "path": .string(path), "label": .string(label), "ariaLabel": .string(ariaLabel)]
        switch input {
        case let .slider(min, max, step, value):
            o["min"] = .number(min)
            o["max"] = .number(max)
            o["step"] = .number(step)
            o["value"] = .number(value)
        case let .choice(options, value):
            o["options"] = .array(options.map(\.json))
            o["value"] = .string(value)
        case let .toggle(value):
            o["value"] = .bool(value)
        case let .text(value, placeholder):
            o["value"] = .string(value)
            if let placeholder { o["placeholder"] = .string(placeholder) }
        case let .colour(value, dark, gradient):
            o["value"] = value.map { .string($0) } ?? .null
            o["dark"] = dark.map { .string($0) } ?? .null
            o["gradient"] = .bool(gradient)
        case let .palette(value, max):
            o["value"] = .array(value.map(\.json))
            o["max"] = .number(Double(max))
        case let .stamps(value, max, options):
            o["value"] = .array(value.map { .string($0) })
            o["max"] = .number(Double(max))
            o["options"] = .array(options.map(\.json))
        }
        if let hint { o["hint"] = .string(hint) }
        if let note { o["note"] = .string(note) }
        return o
    }
}

/// One section of the brush editor.
public struct BrushEditorSection: Equatable, Sendable, Identifiable {
    /// `medium`, `shape`, `grain`, `marks`, `feel`, `behaviour`, `light`, `specialty`, `motion` or `colour`.
    public var id: String
    public var title: String
    public var controls: [BrushEditorControl]

    public init(id: String, title: String, controls: [BrushEditorControl]) {
        self.id = id
        self.title = title
        self.controls = controls
    }

    public var json: JSONObject { ["id": .string(id), "title": .string(title), "controls": .array(controls.map { .object($0.json) })] }
}

/// What a brush has that the host can't use: one facet, in words.
public struct BrushEditorHiddenFacet: Equatable, Sendable {
    public var facet: String
    /// In words, for a sentence: `light`, `wet behaviour`, `a bristle tip`.
    public var label: String
    public var json: JSONValue { ["facet": .string(facet), "label": .string(label)] }
}

public struct BrushEditorScope: Equatable, Sendable {
    /// Facets the brush has that the host can't use (refused or painted without): they get no control and an edit keeps them.
    public var hidden: [BrushEditorHiddenFacet]
    /// A short note naming them ("Also has light and wet behaviour, which Canvas can't use."), or nil.
    public var note: String?
    public var json: JSONObject { ["hidden": .array(hidden.map(\.json)), "note": note.map { .string($0) } ?? .null] }
}

// MARK: - Labels

private func title(_ s: String) -> String {
    guard let first = s.first else { return s }
    return first.uppercased() + s.dropFirst().replacingOccurrences(of: "-", with: " ")
}

private func options(_ values: [String], _ labels: [String: String] = [:]) -> [BrushEditorOption] {
    values.map { BrushEditorOption(value: $0, label: labels[$0] ?? title($0)) }
}

private let MEDIUM_LABELS = ["paint": "Paint", "ink": "Ink", "dry": "Dry media", "spray": "Spray"]
private let TOOL_LABELS = ["eraser": "Eraser", "blender": "Blender", "smudge": "Smudge", "water": "Add water", "dryer": "Dry", "blow": "Blow", "blot": "Blot", "wet-blend": "Wet blend", "wet-drag": "Wet smudge", "knife": "Palette knife"]
private let FAMILY_LABELS = ["dry": "Dry", "ink": "Ink", "wet": "Wet", "thick": "Thick", "metallic": "Metallic", "spray": "Spray", "glow": "Glow", "iridescent": "Iridescent", "strands": "Strands", "stickers": "Stickers", "living": "Living", "ethereal": "Ethereal", "volatile": "Volatile", "reactive": "Reactive"]
private let SHAPE_LABELS = ["round": "Round", "flat": "Flat", "chisel": "Chisel", "bristle": "Bristle", "stamp": "Stamp"]
private let MARKS_LABELS = ["continuous": "Continuous", "scatter": "Spray", "particles": "Particles", "objects": "Stickers", "antimatter": "Antimatter", "scraper": "Scraper", "vortex": "Vortex", "ripple": "Ripple", "portal": "Portal"]
/// How an animated sticker's frames are picked along a stroke (`marks.frameMode`).
private let STICKER_FRAME_MODE_LABELS = ["perform": "Play as drawn", "random": "Random frame"]
private let VORTEX_DIRECTION_LABELS = ["follow": "Follow stroke", "cw": "Clockwise", "ccw": "Counter-clockwise"]
private let SURFACE_LABELS = ["dry": "Dry", "wet": "Wet (flows)", "thick": "Thick (impasto)"]
private let ROTATION_LABELS = ["fixed": "Fixed", "stroke": "Follow stroke", "barrel": "Pen barrel"]
private let PHYSICS_LABELS = ["string": "Strings", "spring": "Springs", "orbit": "Orbits", "flow": "Flow", "elastic": "Elastic", "fuzzy": "Fuzzy"]
private let RENDER_LABELS = ["dot": "Dots", "line": "Lines", "sequence": "Beads", "ribbon": "Ribbon"]
private let APPLICATOR_LABELS = ["brush": "Brush", "tube": "Paint tube", "knife": "Palette knife", "roller": "Roller", "gloop": "Gloop pen", "trowel": "Heavy trowel", "prism": "Prism"]
private let WET_MEDIUM_LABELS = ["watercolor": "Watercolour", "gouache": "Gouache", "oil": "Oil"]
private let STAMP_OPTIONS = STAMP_KINDS.map { BrushEditorOption(value: "editor:\($0)", label: title($0)) }
private let GRAIN_MODE_LABELS = ["texturised": "Texturised (stays put)", "moving": "Moving (rolls with the tip)"]
private let FLIP_LABELS = ["none": "None", "x": "Across", "y": "Along", "xy": "Both"]
/// Engines whose dabs take tip grain, several dabs per step and flips (as `BRUSH_FIELDS` maps them).
private let DAB_ENGINES: Set<String> = ["dab", "eraser", "mixer", "blender", "smudge"]
/// Engines whose brushes offer photochromic and hydrochromic ink (as `normalize.ts` keeps them).
private let CHROMIC_UI = ["dab", "mixer", "impasto", "particle", "bristle", "vortex"]

/// The ariaLabels the paint panels have always used, by facet path.
private let ARIA: [String: String] = [
    "dynamics.rotation": "Brush rotation",
    "tip.blend": "Brush blend",
    "behaviour.mixing": "Brush mixing",
    "behaviour.exchange.dirty": "Dirty brush",
    "marks.physics": "Particle kind",
    "marks.render": "Particle render",
    "marks.ribbonPairs": "Ribbon pairs",
    "marks.stampOrder": "Dot texture order",
    "marks.stampRotation": "Dot rotation",
    "marks.invertMode": "Inversion mode",
    "marks.direction": "Vortex direction",
    "marks.frameMode": "Animated sticker frames",
    "behaviour.wet.medium": "Wet medium",
    "behaviour.thick.applicator": "Impasto tool",
    "light.pressure": "Light follows pressure",
    "tip.grain.source": "Tip grain",
    "dynamics.angleJitter": "Brush rotation jitter",
    "livePatterns.pattern": "Live pattern",
]

private func aria(_ path: String, _ label: String) -> String { ARIA[path] ?? "Brush \(label.lowercased())" }

// MARK: - JavaScript value semantics

// `jsTruthy` (Deserialize.swift) is JavaScript truthiness, `undefined` being nil.

/// `String(v)`.
private func jsStringOf(_ v: JSONValue) -> String {
    switch v {
    case .null: return "null"
    case let .bool(b): return b ? "true" : "false"
    case let .number(n): return JSONValue.jsString(n)
    case let .string(s): return s
    case let .array(a): return a.map { $0 == .null ? "" : jsStringOf($0) }.joined(separator: ",")
    case .object: return "[object Object]"
    }
}

/// `Number(v)`.
private func jsNumberOf(_ v: JSONValue) -> Double {
    switch v {
    case .null: return 0
    case let .bool(b): return b ? 1 : 0
    case let .number(n): return n
    case let .string(s):
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? 0 : Double(t) ?? .nan
    case let .array(a): return a.isEmpty ? 0 : a.count == 1 ? jsNumberOf(.string(jsStringOf(a[0]))) : .nan
    case .object: return .nan
    }
}

// MARK: - Sections

/// What the section builders share: the brush, its engine form, the host's check and the note helpers.
private struct EditorContext {
    let brush: Brush
    let brushJSON: JSONValue
    let profile: BrushHostProfile
    let resolved: PaintBrush
    let resolvedJSON: JSONValue
    let engine: String
    let engineControls: BrushEngineControls?
    /// Warnings by facet, in the order the check first named them (a later reason replaces an earlier one).
    let warned: [(facet: String, reason: String)]
    let refused: Set<String>
    /// The brush paints with an engine this host has: that engine's own controls apply.
    let engineOk: Bool
    let isTool: Bool
    let shape: String
    let marks: String
    let sourceOptions: [BrushEditorOption]
    /// Picking paint up: the Mixer Brush's reservoir carries it where the host has one.
    let exchangeFull: Bool

    init(_ brush: Brush, _ profile: BrushHostProfile, _ sources: [(id: String, name: String)]) {
        self.brush = brush
        brushJSON = .object(brush)
        self.profile = profile
        resolved = resolveBrush(brush)
        resolvedJSON = .object(resolved.json())
        engine = resolveEngine(brush)
        engineControls = brushEngineControls(resolved)
        let issues = checkBrush(brush, profile).issues
        var warned: [(facet: String, reason: String)] = []
        for i in issues where i.severity == "warning" {
            if let k = warned.firstIndex(where: { $0.facet == i.facet }) { warned[k].reason = i.reason } else { warned.append((i.facet, i.reason)) }
        }
        self.warned = warned
        let refused = Set(issues.filter { $0.severity == "error" }.map(\.facet))
        self.refused = refused
        engineOk = !["kind", "tool", "tip.shape", "marks", "behaviour.surface"].contains { refused.contains($0) }
        isTool = brush["kind"]?.stringValue == "tool"
        shape = brush.path("tip.shape")?.stringValue ?? ""
        marks = brush.path("marks.kind")?.stringValue ?? "continuous"
        sourceOptions = sources.map { BrushEditorOption(value: brushSourceRef($0.id), label: $0.name) }
        exchangeFull = (jsTruthy(brush.path("behaviour.exchange.reservoir")) ? profile.reservoir : profile.exchange) == "full"
    }

    func fieldOf(_ facet: String) -> BrushField? { BRUSH_FIELDS.first { $0.facet == facet && $0.engines.contains(engine) } }

    /// The panels set a Mixer Brush's pick-up and mix through `behavior` too; the facet is the same.
    func facetOf(_ enginePath: String) -> String? {
        (BRUSH_FIELDS.first { $0.engine == enginePath && $0.engines.contains(engine) } ?? BRUSH_FIELDS.first { $0.engine == enginePath })?.facet
    }

    /// The brush's own value at a facet path, else the default of the engine it resolves to.
    func value(_ path: String) -> JSONValue? {
        if let own = getPath(brushJSON, path) { return own }
        guard let field = fieldOf(path) else { return nil }
        let v = getPath(resolvedJSON, field.engine)
        if let map = field.map { return map.toFacet(v ?? .null) }
        return v
    }

    func has(_ path: String) -> Bool { jsTruthy(brush.path(path)) }

    func noteFor(_ path: String) -> String? { warned.first { path == $0.facet || path.hasPrefix("\($0.facet).") }?.reason }

    func control(_ path: String, _ label: String, _ ariaLabel: String, hint: String? = nil, _ input: BrushEditorInput) -> BrushEditorControl {
        BrushEditorControl(path: path, label: label, ariaLabel: ariaLabel, note: noteFor(path), hint: hint, input: input)
    }

    func control(_ path: String, _ label: String, _ input: BrushEditorInput) -> BrushEditorControl { control(path, label, aria(path, label), input) }

    func slider(_ c: SliderControl, _ pathIn: String? = nil) -> BrushEditorControl? {
        guard let path = pathIn ?? facetOf(c.path) else { return nil }
        let v = value(path)?.numberValue
        return control(path, c.label, .slider(min: c.min, max: path == "tip.size" ? Swift.min(c.max, MAX_BRUSH_SIZE) : c.max, step: c.step, value: v ?? c.min))
    }

    func slider(_ path: String, _ label: String, _ min: Double, _ max: Double, _ step: Double) -> BrushEditorControl? {
        slider(SliderControl(path: path, label: label, min: min, max: max, step: step))
    }

    func choice(_ path: String, _ label: String, _ opts: [BrushEditorOption], _ fallback: String? = nil) -> BrushEditorControl {
        let v = value(path).map(jsStringOf) ?? fallback ?? opts.first?.value ?? ""
        return control(path, label, .choice(options: opts, value: v))
    }

    func toggle(_ path: String, _ label: String) -> BrushEditorControl { control(path, label, .toggle(value: jsTruthy(value(path)))) }

    /// A slider of a facet path the panels don't have, with its own range and default.
    func facetSlider(_ path: String, _ label: String, _ min: Double, _ max: Double, _ step: Double, _ fallback: Double) -> BrushEditorControl {
        control(path, label, .slider(min: min, max: max, step: step, value: value(path)?.numberValue ?? fallback))
    }

    func full(_ s: String?) -> Bool { s == "full" }
}

private func add(_ sections: inout [BrushEditorSection], _ id: String, _ name: String, _ controls: [BrushEditorControl?]) {
    let list = controls.compactMap { $0 }
    if !list.isEmpty { sections.append(BrushEditorSection(id: id, title: name, controls: list)) }
}

/**
 * Sections of controls for a brush, in order, as the host `profile` (default the paint editor)
 * can render them: only the sections, controls and options the host uses are listed. Facets of
 * the brush the host can't use (a paint brush's light opened in Canvas) get no control, so an
 * edit keeps them as they are; `brushEditorScope` names them. Values are the brush's own, else
 * the defaults of the engine it resolves to. `sources`: the library's image sources, offered as
 * stamps and grain.
 */
public func brushEditorSections(_ brush: Brush, _ profile: BrushHostProfile = PAINT_PROFILE, sources: [(id: String, name: String)] = []) -> [BrushEditorSection] {
    let x = EditorContext(brush, profile, sources)
    var sections: [BrushEditorSection] = []
    add(&sections, "medium", "Medium", mediumControls(x))
    add(&sections, "shape", "Shape", shapeControls(x))
    if let grain = grainControls(x) { add(&sections, "grain", "Tip grain", grain) }
    if !x.isTool && x.profile.marks.count > 1 && x.engineOk { add(&sections, "marks", "Marks", marksControls(x)) }
    add(&sections, "feel", "Feel", feelControls(x))
    add(&sections, "behaviour", x.engineControls?.title ?? "Behaviour", behaviourControls(x) + livingControls(x))
    if !x.isTool && x.full(profile.light) && x.engineOk && x.engineControls?.light == true { add(&sections, "light", "Light", lightControls(x)) }
    if !x.isTool && x.engineOk { add(&sections, "specialty", "Specialty", specialtyControls(x)) }
    if x.full(profile.motion) && x.engineOk && !x.isTool {
        let gradientDefault = x.brush.path("colour.default")?.objectValue?["type"] == .string("gradient")
        let cycleDuration = x.brush.path("motion.cycleDuration")?.numberValue ?? 0
        let canCycle = ECHO_ENGINES.contains(x.engine) && (gradientDefault || cycleDuration > 0)
        var controls: [BrushEditorControl?] = []
        if x.marks == "particles" { controls.append(x.slider("particle.waveSpeed", "Wave speed", 0, 1, 0.01)) }
        if canCycle {
            controls.append(x.control("motion.cycleDuration", "Colour cycle (s)", "Brush colour cycle duration", .slider(min: 0, max: 10, step: 0.1, value: cycleDuration)))
            if cycleDuration > 0 {
                controls.append(x.control("motion.cycleTurns", "Cycle turns", "Brush colour cycle turns", .slider(min: 0.25, max: 20, step: 0.25, value: x.brush.path("motion.cycleTurns")?.numberValue ?? 3)))
            }
        }
        add(&sections, "motion", "Motion", controls)
    }
    if !x.isTool { add(&sections, "colour", "Colour", colourControls(x)) }
    return sections
}

private func mediumControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let kind = x.brush["kind"]?.stringValue ?? ""
    let tool = x.brush["tool"]?.stringValue
    var out: [BrushEditorControl?] = []
    if x.profile.kinds.count > 1 && x.profile.kinds.contains(kind) { out.append(x.choice("kind", "Kind", options(x.profile.kinds, ["mark": "Lays a material", "tool": "Works on paint"]))) }
    if !x.isTool {
        out.append(x.choice("medium", "Medium", [BrushEditorOption(value: "", label: "Any")] + options(BRUSH_MEDIA, MEDIUM_LABELS), ""))
        out.append(x.control("variety", "Variety", "Brush variety", .text(value: x.brush["variety"]?.stringValue ?? "", placeholder: "pencil, oil, highlighter…")))
        out.append(x.choice("family", "Family", [BrushEditorOption(value: "", label: "Automatic")] + options(PAINT_FAMILIES, FAMILY_LABELS), ""))
    }
    if x.isTool, let tool, !tool.isEmpty, x.profile.tools.contains(tool) { out.append(x.choice("tool", "Tool", options(x.profile.tools, TOOL_LABELS))) }
    return out
}

private func shapeControls(_ x: EditorContext) -> [BrushEditorControl?] {
    var out: [BrushEditorControl?] = []
    if !x.refused.contains("tip.shape") { out.append(x.choice("tip.shape", "Tip", options(x.profile.tipShapes.filter { !x.isTool || $0 != "stamp" }, SHAPE_LABELS))) }
    out += BRUSH_SLIDERS.filter { $0.path.hasPrefix("tip.") && $0.path != "tip.smoothing" }.map { x.slider($0) }
    if x.engine == "dab" { out.append(x.choice("tip.blend", "Blend", BLEND_MODES.map { BrushEditorOption(value: $0.id.rawValue, label: $0.label) }, "normal")) }
    if x.shape == "bristle" && x.engineOk, let ec = x.engineControls { out += ec.sliders.filter { $0.path.hasPrefix("bristle.") }.map { x.slider($0) } }
    if x.shape == "stamp" && x.engineOk {
        let value = (x.value("tip.stamps")?.arrayValue ?? []).map { $0.stringValue ?? jsStringOf($0) }
        let opts = x.marks == "objects" ? STAMP_OPTIONS : STAMP_OPTIONS + x.sourceOptions
        out.append(x.control("tip.stamps", "Stamps", "Brush stamps", .stamps(value: value, max: x.marks == "particles" ? MAX_DOT_TEXTURES : MAX_STICKER_STAMPS, options: opts)))
    }
    return out
}

/// Whether the brush lays dabs that take tip grain, several dabs per step and flips.
private func laysDabs(_ x: EditorContext) -> Bool {
    DAB_ENGINES.contains(x.engine) && x.engineOk && x.shape != "bristle" && x.marks != "particles" && x.marks != "objects" && x.marks != "vortex" && x.marks != "ripple"
}

/// Tip grain: texture inside each dab, where the host has it and the brush lays dabs (nil: no section).
private func grainControls(_ x: EditorContext) -> [BrushEditorControl?]? {
    guard laysDabs(x) && x.full(x.profile.tipGrain ?? "none") else { return nil }
    var out: [BrushEditorControl?] = [x.choice("tip.grain.source", "Texture", [BrushEditorOption(value: "", label: "None")] + options(TIP_GRAIN_PATTERNS) + x.sourceOptions, "")]
    if x.has("tip.grain") {
        let grain = x.brush.path("tip.grain")?.objectValue ?? [:]
        out.append(x.choice("tip.grain.mode", "Grain moves", options(BRUSH_GRAIN_MODES, GRAIN_MODE_LABELS), "texturised"))
        out.append(x.control("tip.grain.scale", "Grain scale", "Brush grain scale", .slider(min: 0.1, max: 8, step: 0.05, value: grain["scale"]?.numberValue ?? 1)))
        out.append(x.control("tip.grain.depth", "Grain depth", "Brush grain depth", .slider(min: 0, max: 1, step: 0.01, value: grain["depth"]?.numberValue ?? 0.6)))
        out.append(x.control("tip.grain.contrast", "Grain contrast", "Brush grain contrast", .slider(min: 0, max: 3, step: 0.05, value: grain["contrast"]?.numberValue ?? 1)))
        out.append(x.toggle("tip.grain.invert", "Invert grain"))
    }
    return out
}

private func marksControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let marks = x.marks
    let sliders = x.engineControls?.sliders ?? []
    func engineSliders(_ kind: String, _ prefix: String) -> [SliderControl] {
        marks == kind ? sliders.filter { $0.path.hasPrefix(prefix) && $0.path != "particle.waveSpeed" } : []
    }
    var out: [BrushEditorControl?] = [x.choice("marks.kind", "Laid as", options(x.profile.marks, MARKS_LABELS), "continuous")]
    if marks == "particles" {
        out.append(x.choice("marks.physics", "Particles", options(PARTICLE_KINDS, PHYSICS_LABELS)))
        out.append(x.choice("marks.render", "Drawn as", options(PARTICLE_RENDERS, RENDER_LABELS)))
        if x.value("marks.render") == .string("ribbon") { out.append(x.choice("marks.ribbonPairs", "Ribbon joins", options(RIBBON_PAIRS, ["adjacent": "Neighbours", "first-last": "Outermost"]))) }
        if x.shape == "stamp" {
            out.append(x.choice("marks.stampOrder", "Texture order", options(DOT_TEXTURE_ORDERS, ["sequence": "In turn", "random": "Random"])))
            out.append(x.choice("marks.stampRotation", "Texture turn", options(DOT_ROTATIONS, ["follow": "Follow motion", "random": "Random", "fixed": "Tip angle"])))
        }
    }
    if marks == "antimatter" { out.append(x.choice("marks.invertMode", "Inversion mode", options(ANTIMATTER_INVERT_MODES, ["rgb": "RGB", "oklab": "OKLab"]), "rgb")) }
    if marks == "objects" { out.append(x.choice("marks.frameMode", "Animated frames", options(STICKER_FRAME_MODES, STICKER_FRAME_MODE_LABELS), "perform")) }
    if marks == "vortex" { out.append(x.choice("marks.direction", "Direction", options(VORTEX_DIRECTIONS, VORTEX_DIRECTION_LABELS), "follow")) }
    let laid = engineSliders("particles", "particle.") + engineSliders("objects", "sticker.") + engineSliders("antimatter", "antimatter.") + engineSliders("scraper", "scraper.") + engineSliders("vortex", "vortex.") + engineSliders("ripple", "ripple.")
    out += laid.map { x.slider($0) }
    return out
}

private let FEEL_PATHS = ["tip.smoothing", "pressureSmoothing", "dynamics.minSize", "dynamics.tiltSize", "dynamics.velocitySize"]

private func feelControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let feel = BRUSH_SLIDERS.filter { FEEL_PATHS.contains($0.path) }.filter { !($0.path == "dynamics.tiltSize" && !x.full(x.profile.tilt)) && !($0.path == "dynamics.velocitySize" && !x.full(x.profile.velocity)) }
    var out: [BrushEditorControl?] = feel.map { x.slider($0) }
    out.append(x.toggle("dynamics.pressureSize", "Pressure → size"))
    out.append(x.toggle("dynamics.pressureOpacity", "Pressure → opacity"))
    out.append(x.choice("dynamics.rotation", "Rotation", options(BRUSH_ROTATIONS, ROTATION_LABELS)))
    // Variety for stamp and image tips: several dabs per step, jitter and flips.
    guard laysDabs(x) && x.shape == "stamp" else { return out }
    func jitter(_ path: String, _ label: String, _ max: Double = 1, _ step: Double = 0.01) -> BrushEditorControl {
        x.control(path, label, .slider(min: 0, max: max, step: step, value: jsNumberOf(x.value(path) ?? .number(0))))
    }
    if x.full(x.profile.dabCount ?? "none") { out.append(x.control("dynamics.count", "Count", "Brush dab count", .slider(min: 1, max: 16, step: 1, value: x.brush.path("dynamics.count")?.numberValue ?? 1))) }
    out.append(jitter("dynamics.scatter", "Scatter", 4))
    out.append(jitter("dynamics.angleJitter", "Rotation jitter"))
    out.append(jitter("dynamics.sizeJitter", "Size jitter"))
    out.append(x.choice("dynamics.flip", "Flip", options(BRUSH_FLIPS, FLIP_LABELS), "none"))
    return out
}

private let SPECIAL_SLIDER_PREFIXES = ["bristle", "particle", "sticker", "antimatter", "scraper", "vortex", "ripple", "iridescence", "culture", "echo", "gravity", "undead", "shy", "time", "infection", "elastic", "weathering", "ghost", "mutation"]

private func behaviourControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let profile = x.profile
    let engine = x.engine
    let ec = x.engineControls
    let engineSliders = (x.engineOk ? (ec?.sliders ?? []) : []).filter { c in
        !SPECIAL_SLIDER_PREFIXES.contains { c.path.hasPrefix("\($0).") } && c.path != "light.amount" && c.path != "impasto.rim" && c.path != "impasto.clarity"
    }
    func exchangeOk(_ path: String?) -> Bool {
        guard let path, path.hasPrefix("behaviour.exchange") else { return true }
        return path.hasPrefix("behaviour.exchange.reservoir") ? x.full(profile.reservoir) : x.exchangeFull
    }
    var out: [BrushEditorControl?] = []
    if !x.isTool && profile.surfaces.count > 1 && !x.refused.contains("behaviour.surface") { out.append(x.choice("behaviour.surface", "Surface", options(profile.surfaces, SURFACE_LABELS), "dry")) }
    if x.full(profile.grain) { out.append(x.slider(SliderControl(path: "grain", label: "Grain", min: 0, max: 1, step: 0.01), "behaviour.grain")) }
    if engine == "wet" && x.engineOk && !x.isTool { out.append(x.choice("behaviour.wet.medium", "Medium", options(WET_MEDIA, WET_MEDIUM_LABELS), "watercolor")) }
    if engine == "impasto" && x.engineOk && !x.isTool { out.append(x.choice("behaviour.thick.applicator", "Tool", options(IMPASTO_TOOLS, APPLICATOR_LABELS), "brush")) }
    out += engineSliders.map { exchangeOk(x.facetOf($0.path)) ? x.slider($0) : nil }
    if x.engineOk, ec?.mixingPath != nil, engine == "wet" || x.exchangeFull, x.fieldOf("behaviour.mixing") != nil {
        out.append(x.choice("behaviour.mixing", "Mixing", options(["pigment", "rgb"], ["pigment": "Pigment", "rgb": "RGB"])))
    }
    if x.engineOk, ec?.dirty == true, x.exchangeFull, x.fieldOf("behaviour.exchange.dirty") != nil { out.append(x.toggle("behaviour.exchange.dirty", "Dirty brush")) }
    if engine == "mixer" && x.engineOk && x.full(profile.reservoir) { out.append(x.toggle("behaviour.exchange.reservoir.refill", "Load each stroke")) }
    let eraser = x.isTool && x.brush["tool"]?.stringValue == "eraser" && x.full(profile.time ?? "none")
    if eraser { out.append(x.control("time", "Turns back time", "Brush time", .toggle(value: x.has("time")))) }
    if eraser && x.has("time") {
        out.append(x.slider("time.depth", "Steps back", 1, 50, 1))
        out.append(x.toggle("time.pressure", "Pressure sets depth"))
    }
    if !x.isTool && x.full(profile.culture ?? "none") && x.marks != "objects" { out.append(x.control("culture", "Biopaint (mycelial ink)", "Brush biopaint", .toggle(value: x.has("culture")))) }
    if x.has("culture") && !x.isTool && x.full(profile.culture ?? "none") {
        out += CULTURE_SLIDERS.map { x.slider($0) }
    }
    return out
}

/// Echo, gravity, undead, infection, weathering, elastic and shy paint: a toggle each, and their settings once on.
private func livingControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let profile = x.profile
    let surface = x.brush.path("behaviour.surface")?.stringValue
    let lays = x.marks == "continuous" || x.marks == "scatter" || x.marks == "particles"
    // Echo paint: mark brushes that lay their marks from the pen path alone.
    let echoOk = !x.isTool && x.full(profile.echo ?? "none") && surface != "wet" && lays
    // Gravity paint: continuous mark brushes lay a well along the stroke.
    let gravityOk = !x.isTool && x.full(profile.gravity ?? "none") && x.marks == "continuous"
    // Shy paint: dry, flat mark brushes whose pixels are the whole stroke.
    let shyOk = !x.isTool && surface != "wet" && surface != "thick" && lays
    var out: [BrushEditorControl?] = []
    func facet(_ ok: Bool, _ path: String, _ label: String, _ ariaLabel: String, _ settings: () -> [BrushEditorControl?]) {
        guard ok else { return }
        out.append(x.control(path, label, ariaLabel, .toggle(value: x.has(path))))
        if x.has(path) { out += settings() }
    }
    facet(echoOk, "echo", "Echo", "Brush echo") {
        [
            x.slider("echo.count", "Echoes", 1, 8, 1),
            x.slider("echo.delay", "Echo delay (s)", 0.1, 10, 0.1),
            x.slider("echo.decay", "Echo decay", 0, 0.9, 0.01),
            x.slider("echo.dx", "Echo drift x", -200, 200, 1),
            x.slider("echo.dy", "Echo drift y", -200, 200, 1),
            x.slider("echo.rotate", "Echo turn", -90, 90, 1),
            x.slider("echo.scale", "Echo growth", 0.5, 1.5, 0.01),
        ]
    }
    facet(gravityOk, "gravity", "Gravity well", "Brush gravity") {
        [
            x.slider("gravity.mass", "Mass", 0, 1, 0.01),
            x.slider("gravity.reach", "Reach (tip radii)", 1, 40, 1),
            x.choice("gravity.sign", "Pull", options(["attract", "repel"], ["attract": "Attract", "repel": "Repel"])),
            x.slider("gravity.override", "Tilt override", 0, 1, 0.01),
        ]
    }
    facet(echoOk && x.full(profile.undead ?? "none"), "undead", "Undead", "Brush undead") {
        [x.slider("undead.rise", "Rises after (s)", 0.5, 60, 0.5), x.slider("undead.fade", "Fade per return", 0, 0.9, 0.01), x.slider("undead.lives", "Lives", 1, 9, 1), x.slider("undead.chaos", "Chaos", 0, 1, 0.01)]
    }
    facet(echoOk && x.full(profile.infection ?? "none"), "infection", "Infects other paint", "Brush infection") {
        [x.slider("infection.rate", "Spreads (px/s)", 1, 60, 1), x.slider("infection.jump", "Jumps gaps (px)", 0, 12, 1), x.slider("infection.strength", "Strength", 0, 1, 0.01), x.slider("infection.reach", "Reach (px)", 8, 1000, 1), x.slider("infection.chaos", "Chaos", 0, 1, 0.01)]
    }
    facet(shyOk && x.full(profile.weathering ?? "none"), "weathering", "Weathers by the surface", "Brush weathering") {
        [x.slider("weathering.recess", "Into recesses", 0, 1, 0.01), x.slider("weathering.ridge", "Onto ridges", 0, 1, 0.01), x.slider("weathering.metal", "Onto metal", 0, 1, 0.01)]
    }
    facet(shyOk && x.full(profile.elastic ?? "none"), "elastic", "Stays springy", "Brush elastic") {
        [x.slider("elastic.tension", "Tension", 0.05, 1, 0.01), x.slider("elastic.damping", "Damping", 0.01, 1, 0.01)]
    }
    facet(shyOk && x.full(profile.shy ?? "none"), "shy", "Shy", "Brush shy") {
        [
            x.slider("shy.reach", "Notices within (px)", 4, 120, 1),
            x.slider("shy.speed", "Retreats up to (px)", 1, 40, 1),
            x.slider("shy.recover", "Creeps back", 0, 1, 0.01),
            x.slider("shy.falloff", "Flinch spreads (px)", 8, 400, 1),
            x.choice("shy.afraid", "Afraid of", options(["both", "cursor", "paint"], ["both": "Cursor and paint", "cursor": "Cursor", "paint": "Paint"])),
        ]
    }
    return out
}

/// Glowing light paint only: its secondary controls once the brush lays light.
private func lightControls(_ x: EditorContext) -> [BrushEditorControl?] {
    var out: [BrushEditorControl?] = [x.slider("light.amount", "Light", 0, 1, 0.01)]
    guard (x.brush.path("light.amount")?.numberValue ?? 0) > 0 else { return out }
    out.append(x.toggle("light.pressure", "Light follows pressure"))
    if x.engine == "impasto" {
        out.append(x.slider("impasto.rim", "Rim", 0, 1, 0.01))
        out.append(x.slider("impasto.clarity", "Clarity", 0, 1, 0.01))
    }
    out.append(x.control("light.spill.radius", "Spill", "Brush light spill", .slider(min: 0, max: 128, step: 1, value: x.brush.path("light.spill.radius")?.numberValue ?? 24)))
    out.append(x.toggle("light.glow", "Suggest a glow"))
    return out
}

private let SPECIALTY_LABELS = ["fluorescence": "UV fluorescence", "thermochromic": "Thermochromic ink", "photochromic": "Photochromic ink", "hydrochromic": "Hydrochromic ink", "phosphor": "Glow-in-the-dark", "marbling": "Marbling", "iridescence": "Thin-film iridescence", "glitter": "Glitter", "puff": "Puff paint", "encaustic": "Encaustic wax", "flock": "Flocked velvet", "ferro": "Ferrofluid", "ghost": "Ghost paint", "mutation": "Mutation paint", "livePatterns": "Live pattern"]
private let SPECIALTY_ARIAS = ["fluorescence": "Brush UV fluorescence", "thermochromic": "Brush thermochromic ink", "photochromic": "Brush photochromic ink", "hydrochromic": "Brush hydrochromic ink", "phosphor": "Brush glow-in-the-dark paint", "marbling": "Brush marbling", "iridescence": "Brush thin-film iridescence", "glitter": "Brush glitter", "puff": "Brush puff paint", "encaustic": "Brush encaustic wax", "flock": "Brush flocked velvet", "ferro": "Brush ferrofluid", "ghost": "Brush ghost paint", "mutation": "Brush mutation paint", "livePatterns": "Live pattern"]
private let SPECIALTY_PATHS = ["fluorescence": "fluorescence.enabled", "thermochromic": "thermochromic.enabled", "photochromic": "photochromic.enabled", "hydrochromic": "hydrochromic.enabled", "phosphor": "phosphor.enabled", "marbling": "marbling.enabled", "iridescence": "iridescence", "glitter": "glitter", "puff": "puff", "encaustic": "encaustic", "flock": "flock", "ferro": "ferro.enabled", "ghost": "ghost.enabled", "mutation": "mutation.enabled", "livePatterns": "livePatterns.pattern"]

/// Which specialty kinds the host and engine can paint, by kind.
private func specialtySupport(_ x: EditorContext) -> [String: Bool] {
    let engine = x.engine
    let marks = x.marks
    let lays = x.engineControls?.light == true
    let smartInks = x.profile.id == "paint" && lays
    let chromic = smartInks && CHROMIC_UI.contains(engine)
    let reservoir = x.brush.path("behaviour.exchange.reservoir").map(jsTruthy) ?? false
    let film = x.full(x.profile.iridescence ?? "none") && x.engineControls?.iridescence == true && marks != "objects" && marks != "antimatter" && marks != "ripple"
    return [
        "fluorescence": smartInks,
        "thermochromic": smartInks,
        // Laid by a dry twin stroke, so not on wet, sticker, scraper, antimatter or portal brushes.
        "photochromic": chromic,
        "hydrochromic": chromic,
        "phosphor": chromic,
        "marbling": chromic,
        "iridescence": film,
        // Glitter lies in the same film channel, so wherever a film can go.
        "glitter": film,
        "ferro": x.full(x.profile.ferro ?? "none") && lays,
        // Puff paint puffs in the paint editor's heat field; it is thick paint (Behaviour → surface thick).
        "puff": x.profile.id == "paint" && lays && engine == "impasto",
        "encaustic": x.profile.id == "paint" && lays && engine == "impasto",
        // Flock lies in the film channel like glitter, but a vortex only swirls it.
        "flock": film && engine != "vortex",
        "ghost": engine == "wet" && x.profile.surfaces.contains("wet") && x.full(x.profile.light) && !x.has("mutation"),
        "mutation": x.profile.id == "paint" && ["dab", "wet", "impasto", "particle", "bristle"].contains(engine) && marks != "objects" && marks != "antimatter" && marks != "ripple" && !reservoir,
        "livePatterns": engine == "wet" && x.full(x.profile.livePatterns ?? "none"),
    ]
}

/// The settings of one specialty kind, shown once it is on.
private func specialtySettings(_ x: EditorContext, _ kind: String) -> [BrushEditorControl] {
    let b = x.brush
    func colour(_ path: String, _ label: String, _ ariaLabel: String, _ fallback: String? = nil) -> BrushEditorControl {
        x.control(path, label, ariaLabel, .colour(value: b.path(path)?.stringValue ?? fallback, dark: nil, gradient: false))
    }
    switch kind {
    case "fluorescence": return [x.facetSlider("fluorescence.amount", "UV glow", 0, 1, 0.01, 0.8), x.toggle("fluorescence.invisible", "Invisible in daylight")]
    case "thermochromic": return [colour("thermochromic.hotColor", "Hot colour", "Brush thermochromic hot colour"), x.facetSlider("thermochromic.threshold", "Heat threshold", 0.05, 0.95, 0.01, 0.5)]
    case "photochromic": return [colour("photochromic.uvColor", "UV colour", "Brush photochromic UV colour"), x.facetSlider("photochromic.threshold", "UV threshold", 0.05, 0.95, 0.01, 0.3)]
    case "hydrochromic": return [colour("hydrochromic.wetColor", "Wet colour", "Brush hydrochromic wet colour"), x.facetSlider("hydrochromic.threshold", "Wet threshold", 0.05, 0.95, 0.01, 0.3)]
    case "phosphor": return [colour("phosphor.color", "Glow colour", "Brush glow-in-the-dark colour", "#7dff9a"), x.facetSlider("phosphor.amount", "Glow", 0, 1, 0.01, 0.8)]
    case "marbling":
        return [
            x.control("marbling.action", "Marbling stroke", "Brush marbling stroke", .choice(options: [BrushEditorOption(value: "drop", label: "Drop ink"), BrushEditorOption(value: "drag", label: "Stylus or comb")], value: b.path("marbling.action")?.stringValue ?? "drop")),
            x.facetSlider("marbling.tines", "Comb teeth", 1, 40, 1, 1),
            x.facetSlider("marbling.spacing", "Spacing", 2, 400, 1, 16),
            x.facetSlider("marbling.strength", "Pull", 0.05, 3, 0.05, 1),
        ]
    case "iridescence":
        return [
            x.facetSlider("iridescence.thickness", "Film (nm)", 100, 1000, 5, 400),
            x.facetSlider("iridescence.ior", "Film IOR", 1.2, 2, 0.01, 1.5),
            x.facetSlider("iridescence.pressureToThickness", "Pressure → film", 0, 1, 0.01, 0),
            x.facetSlider("iridescence.contour", "Oil contours", 0, 1, 0.01, 0),
            x.facetSlider("iridescence.settle", "Settle time (s)", 0, 10, 0.1, 0),
        ]
    case "glitter": return [x.facetSlider("glitter.amount", "Flakes", 0, 1, 0.01, 0.6), x.facetSlider("glitter.size", "Flake size (px)", 1.5, 10, 0.5, 3), x.toggle("glitter.holographic", "Holographic")]
    case "puff":
        return [
            x.choice("puff.style", "Style", [BrushEditorOption(value: "porous", label: "Porous"), BrushEditorOption(value: "marshmallow", label: "Marshmallow")], "porous"),
            x.facetSlider("puff.expansion", "Puff height", 0, 1, 0.01, 0.7),
            x.facetSlider("puff.threshold", "Puff heat", 0.05, 0.95, 0.01, 0.5),
            x.facetSlider("puff.foam", "Foam", 0, 1, 0.01, 0.5),
            x.toggle("puff.instant", "Auto-puff"),
        ]
    case "flock": return [x.facetSlider("flock.pile", "Pile length", 0, 1, 0.01, 0.5), x.facetSlider("flock.sheen", "Sheen", 0, 1, 0.01, 0.6), x.facetSlider("flock.crush", "Crush", 0, 1, 0.01, 0)]
    case "encaustic": return [x.facetSlider("encaustic.melt", "Melt heat", 0.05, 0.95, 0.01, 0.4), x.facetSlider("encaustic.flow", "Flow", 0, 1, 0.01, 0.6), x.facetSlider("encaustic.blend", "Blend", 0, 1, 0.01, 0.5)]
    case "ferro": return [x.facetSlider("ferro.amount", "Ferrofluid", 0, 1, 0.01, 0.8), x.facetSlider("ferro.wavelength", "Spike spacing", 4, 64, 1, 16), x.facetSlider("ferro.threshold", "Spike threshold", 0.01, 0.95, 0.01, 0.12)]
    case "ghost": return [x.facetSlider("ghost.linger", "Linger (s)", 0.5, 60, 0.5, 4), x.facetSlider("ghost.smear", "Smear", 0, 1, 0.01, 0.3)]
    case "mutation": return [x.facetSlider("mutation.settle", "Settle (s)", 0.5, 10, 0.5, 1.5), x.facetSlider("mutation.patience", "Patience (s)", 5, 300, 5, 45), x.facetSlider("mutation.fade", "Fade (s)", 0.5, 10, 0.5, 2)]
    case "livePatterns":
        return [x.facetSlider("livePatterns.scale", "Pattern scale", 0.5, 4, 0.1, 1), x.facetSlider("livePatterns.contrast", "Pattern contrast", 0, 2, 0.05, 1), x.facetSlider("livePatterns.relief", "Pattern relief", 0, 1, 0.05, 0)]
    default: return []
    }
}

/// Specialty paint: each kind an opt-in toggle; its settings and how to use it once it is on.
private func specialtyControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let on = Set(brushSpecialties(x.brush))
    let support = specialtySupport(x)
    var out: [BrushEditorControl?] = []
    for s in BRUSH_SPECIALTIES where support[s.id] == true {
        let path = SPECIALTY_PATHS[s.id] ?? s.id
        let label = SPECIALTY_LABELS[s.id] ?? s.label
        let ariaLabel = SPECIALTY_ARIAS[s.id] ?? label
        let hint = on.contains(s.id) ? s.howToUse : nil
        if s.id == "livePatterns" {
            let pattern = x.brush.path("livePatterns.pattern").flatMap { $0 == .null ? nil : jsStringOf($0) } ?? (x.has("livePatterns") ? "spots" : "none")
            out.append(x.control(path, label, ariaLabel, hint: hint, .choice(options: [BrushEditorOption(value: "none", label: "None")] + options(LIVE_PATTERN_KINDS), value: pattern)))
        } else {
            out.append(x.control(path, label, ariaLabel, hint: hint, .toggle(value: on.contains(s.id))))
        }
        if on.contains(s.id) { out += specialtySettings(x, s.id) }
    }
    return out
}

private func colourControls(_ x: EditorContext) -> [BrushEditorControl?] {
    let own = x.brush.path("colour.default")
    func hex(_ c: JSONValue) -> String? { c.stringValue != nil ? brushColourHex(c, "light") : nil }
    let pair = isDualColor(own) ? own : nil
    var out: [BrushEditorControl?] = []
    if !x.refused.contains("colour.default") {
        let value: String? = pair != nil ? brushColourHex(pair!, "light") : own.flatMap(hex)
        let dark = pair.flatMap { brushColourHex($0, "dark") }
        // `typeof own === 'object'`: an object, an array or null.
        let objectLike: Bool = { switch own { case .some(.object), .some(.array), .some(.null): return true; default: return false } }()
        out.append(x.control("colour.default", "Default colour", "Brush default colour", .colour(value: value, dark: dark, gradient: objectLike && pair == nil)))
    }
    let palette: [BrushPaletteEntry] = (x.brush.path("colour.palette")?.arrayValue ?? []).compactMap { c in
        if isDualColor(c) { return .dual(light: brushColourHex(c, "light") ?? "", dark: brushColourHex(c, "dark") ?? "") }
        return hex(c).map { .solid($0) }
    }
    out.append(x.control("colour.palette", "Palette", "Brush palette", .palette(value: palette, max: MAX_BRUSH_PALETTE)))
    out.append(x.toggle("colour.own", "Always its own colour"))
    return out
}

// MARK: - Scope

private let MARKS_WORDS = ["particles": "particle marks", "objects": "sticker marks", "continuous": "continuous marks", "antimatter": "antimatter marks", "scraper": "scraper marks", "vortex": "vortex marks", "ripple": "ripple marks", "portal": "portal marks"]

private let HIDDEN_WORDS: [String: String] = [
    "behaviour.exchange.reservoir": "a Mixer Brush reservoir", "behaviour.exchange": "paint pick-up", "behaviour.grain": "paper grain", "tip.grain": "tip grain",
    "dynamics.count": "several dabs per step", "light": "light", "livePatterns": "live patterns", "fluorescence": "UV-fluorescent ink", "thermochromic": "thermochromic ink",
    "photochromic": "photochromic ink", "hydrochromic": "hydrochromic ink", "phosphor": "glow-in-the-dark paint", "marbling": "marbling", "iridescence": "iridescence",
    "glitter": "glitter", "puff": "puff paint", "encaustic": "encaustic wax", "flock": "flocked velvet", "ghost": "ghost paint", "mutation": "mutation paint", "culture": "biopaint",
    "echo": "echo paint", "gravity": "gravity paint", "undead": "undead paint", "shy": "shy paint", "time": "time paint", "infection": "infection paint", "elastic": "elastic paint",
    "weathering": "weathering paint", "motion": "motion", "dynamics.velocity": "velocity dynamics", "dynamics.tilt": "tilt dynamics",
]

private func hiddenLabel(_ issue: BrushIssue, _ b: Brush) -> String? {
    switch issue.facet {
    case "kind", "tool":
        guard b["kind"]?.stringValue == "tool" else { return "its marks" }
        let tool = b["tool"]?.stringValue
        return "the \((tool.flatMap { TOOL_LABELS[$0] } ?? tool ?? "tool").lowercased()) tool"
    case "tip.shape":
        return "a \(b.path("tip.shape").map(jsStringOf) ?? "undefined") tip"
    case "marks":
        return MARKS_WORDS[b.path("marks.kind")?.stringValue ?? "continuous"] ?? "its marks"
    case "behaviour.surface":
        return "\(b.path("behaviour.surface").map(jsStringOf) ?? "dry") behaviour"
    case "colour.default":
        return "a \(brushColourKind(b.path("colour.default") ?? .null)) default colour"
    default:
        // Palette colours the host skips keep their control (with a note); sticker refs are checked elsewhere.
        return HIDDEN_WORDS[issue.facet]
    }
}

private func sentence(_ words: [String]) -> String {
    words.count < 2 ? (words.first ?? "") : "\(words.dropLast().joined(separator: ", ")) and \(words.last!)"
}

/**
 * What the editor leaves out of a brush for this host: the facets the host refuses or paints
 * without, which `brushEditorSections` gives no control, so saving an edit keeps them unchanged
 * for the hosts that use them. `note` names them for the editor to show.
 */
public func brushEditorScope(_ brush: Brush, _ profile: BrushHostProfile = PAINT_PROFILE) -> BrushEditorScope {
    var hidden: [BrushEditorHiddenFacet] = []
    for issue in checkBrush(brush, profile).issues {
        if let label = hiddenLabel(issue, brush), !hidden.contains(where: { $0.label == label }) { hidden.append(BrushEditorHiddenFacet(facet: issue.facet, label: label)) }
    }
    return BrushEditorScope(hidden: hidden, note: hidden.isEmpty ? nil : "Also has \(sentence(hidden.map(\.label))), which \(profile.name) can't use.")
}

// MARK: - Editing

/// The specialty toggles of the brush editor (`<facet>.enabled`): the facet each switches and what it starts with.
private let SPECIALTY_TOGGLES: [String: (facet: String, fresh: JSONObject)] = [
    "fluorescence.enabled": ("fluorescence", ["amount": 0.8]),
    "thermochromic.enabled": ("thermochromic", ["hotColor": "#f97316", "threshold": 0.5]),
    "photochromic.enabled": ("photochromic", ["uvColor": "#7c3aed", "threshold": 0.3]),
    "hydrochromic.enabled": ("hydrochromic", ["wetColor": "#0ea5e9", "threshold": 0.3]),
    "phosphor.enabled": ("phosphor", ["color": "#7dff9a", "amount": 0.8]),
    "marbling.enabled": ("marbling", ["action": "drop", "tines": 1, "spacing": 16, "strength": 1]),
    "ferro.enabled": ("ferro", ["amount": 0.8]),
    "ghost.enabled": ("ghost", [:]),
    "mutation.enabled": ("mutation", [:]),
]

/// Facets a mark brush has that a tool has not, dropped when the kind becomes `tool`.
private let MARK_ONLY_FACETS = ["medium", "variety", "family", "marks", "light", "fluorescence", "thermochromic", "photochromic", "hydrochromic", "phosphor", "marbling", "iridescence", "glitter", "puff", "encaustic", "flock", "ghost", "mutation", "ferro", "culture", "echo", "gravity", "undead", "shy", "infection", "elastic", "weathering", "colour"]

/// Facets the editor switches on with `{}` (or a starting value) and off by removing them.
private let OPT_IN_FACETS: [String: JSONObject] = [
    "iridescence": ["thickness": 400], "glitter": ["amount": 0.6, "size": 3], "flock": [:], "culture": ["species": "mycelium"], "echo": [:], "gravity": [:],
    "undead": [:], "weathering": [:], "elastic": [:], "infection": [:], "time": [:], "shy": [:],
]

private func isNullish(_ v: JSONValue?) -> Bool { v == nil || v == .null }

/// Removes the value at a dot path (`delete parent[last]`), when its parent is an object.
private func removePath(_ o: inout JSONObject, _ keys: ArraySlice<String>) {
    guard let head = keys.first else { return }
    if keys.count == 1 {
        o[head] = nil
        return
    }
    guard var child = o[head]?.objectValue else { return }
    removePath(&child, keys.dropFirst())
    o[head] = .object(child)
}

/// The kind changed: a tool drops what only marks have; a mark drops its tool.
private func setKind(_ next: inout JSONObject, _ value: JSONValue?) {
    if value == .string("tool") {
        for k in MARK_ONLY_FACETS { next[k] = nil }
        if isNullish(next["tool"]) { next["tool"] = "eraser" }
        if next.path("tip.shape") == .string("stamp") {
            var tip: JSONObject = ["shape": "round"]
            if let size = next.path("tip.size") { tip["size"] = size }
            next["tip"] = .object(tip)
        }
    } else {
        next["tool"] = nil
    }
    next["kind"] = value
}

/// The marks changed: they start afresh, and stickers and non-continuous marks change the tip.
private func setMarks(_ next: inout JSONObject, _ value: JSONValue?) {
    if value == .string("continuous") { next["marks"] = nil } else { next["marks"] = .object(value.map { ["kind": $0] } ?? [:]) }
    var tip = next["tip"]?.objectValue ?? [:]
    if value != .string("continuous") && tip["shape"] == .string("bristle") {
        tip["shape"] = "round"
        tip["bristle"] = nil
    }
    if value == .string("objects") { tip["shape"] = "stamp" }
    next["tip"] = .object(tip)
}

/// Puff paint and encaustic wax are thick paint: switching them on makes the surface thick.
private func makeThick(_ next: inout JSONObject) {
    if resolveEngine(next) != "impasto" {
        var behaviour = next["behaviour"]?.objectValue ?? [:]
        behaviour["surface"] = "thick"
        next["behaviour"] = .object(behaviour)
    }
}

/// Applies one control's change to a copy of the brush, before normalising.
private func applyEditorValue(_ next: inout JSONObject, _ path: String, _ value: JSONValue?) {
    let on = jsTruthy(value)
    if path == "kind" {
        setKind(&next, value)
    } else if path == "marks.kind" {
        setMarks(&next, value)
    } else if path == "puff" {
        if on {
            let puff = next["puff"]
            let expansion = puff?.objectValue?["expansion"]
            let laysPuff = jsTruthy(puff) && (isNullish(expansion) ? 0.7 : expansion?.numberValue ?? -1) > 0
            if !laysPuff {
                var p = puff?.objectValue ?? [:]
                p["expansion"] = 0.7
                next["puff"] = .object(p)
            }
            makeThick(&next)
        } else {
            next["puff"] = nil
        }
    } else if path == "encaustic" {
        if on {
            if isNullish(next["encaustic"]) { next["encaustic"] = .object([:]) }
            makeThick(&next)
        } else {
            next["encaustic"] = nil
        }
    } else if let fresh = OPT_IN_FACETS[path] {
        if !on { next[path] = nil } else if isNullish(next[path]) { next[path] = .object(fresh) }
    } else if let toggle = SPECIALTY_TOGGLES[path] {
        if !on {
            next[toggle.facet] = nil
        } else if !brushSpecialties(next).contains(toggle.facet) {
            // Off, or present but laying none (`amount` 0): start with paint that shows.
            var o = next[toggle.facet]?.objectValue ?? [:]
            for (k, v) in toggle.fresh { o[k] = v }
            next[toggle.facet] = .object(o)
        }
    } else if path == "motion.cycleDuration" && (value == .number(0) || value == nil || value == .string("")) {
        if var motion = next["motion"]?.objectValue {
            motion["cycleDuration"] = nil
            motion["cycleTurns"] = nil
            next["motion"] = motion.isEmpty ? nil : .object(motion)
        }
    } else if path == "livePatterns.pattern" && (value == .string("none") || value == nil || value == .string("")) {
        next["livePatterns"] = nil
    } else if path == "tip.grain.source" && (value == nil || value == .string("")) {
        var tip = next["tip"]?.objectValue ?? [:]
        tip["grain"] = nil
        next["tip"] = .object(tip)
    } else if path == "tip.shape" && value != .string("stamp") {
        var tip = next["tip"]?.objectValue ?? [:]
        tip["shape"] = value
        tip["stamps"] = nil
        if value != .string("bristle") { tip["bristle"] = nil }
        next["tip"] = .object(tip)
    } else if value == nil || value == .string("") {
        removePath(&next, ArraySlice(path.split(separator: ".").map(String.init)))
    } else if let value {
        setPath(&next, path, value)
    }
}

/**
 * The brush with one control's value set (nil, JavaScript's `undefined`, removes it), normalised.
 * Changing the kind, the marks or the tip shape starts that facet afresh. Returns the brush and
 * what was clamped or dropped; an invalid change returns the brush unchanged with the reason.
 */
public func setBrushEditorValue(_ brush: Brush, _ path: String, _ value: JSONValue?) -> (brush: Brush, problems: [String]) {
    var next = brush
    applyEditorValue(&next, path, value)
    var problems: [String] = []
    do {
        return (try normalizeBrushSpec(.object(next), &problems), problems)
    } catch {
        return (brush, [(error as? BrushSpecError)?.message ?? error.localizedDescription])
    }
}

/**
 * The brush with an image source as its tip (`as: "tip"`: a stamp tip laying it) or as its grain
 * (`as: "grain"`), normalised, as `setBrushEditorValue` returns it (`withBrushSource` in
 * `brushes/ui.ts`). `ref` is a `source:<id>` ref.
 */
public func withBrushSource(_ brush: Brush, _ ref: String, as role: String) -> (brush: Brush, problems: [String]) {
    if role == "grain" { return setBrushEditorValue(brush, "tip.grain.source", .string(ref)) }
    let isStamp = brush["tip"]?.objectValue?["shape"]?.stringValue == "stamp"
    let stamp = isStamp ? (brush: brush, problems: [String]()) : setBrushEditorValue(brush, "tip.shape", .string("stamp"))
    let r = setBrushEditorValue(stamp.brush, "tip.stamps", .array([.string(ref)]))
    return (r.brush, stamp.problems + r.problems)
}
