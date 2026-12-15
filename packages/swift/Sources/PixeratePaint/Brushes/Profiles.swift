import Foundation
import PixerateCore

/**
 * Host profiles (`brushes/profiles.ts`): what each host can render of a brush, and the check that
 * says which facets it refuses (`error`) or paints without (`warning`), with a reason and a fix.
 */

public struct BrushHostProfile: Sendable {
    public var id: String
    public var name: String
    public var kinds: [String]
    public var tools: [String]
    public var tipShapes: [String]
    public var marks: [String]
    public var surfaces: [String]
    /// `full`, `ignored` or `none`.
    public var exchange: String
    public var reservoir: String
    public var grain: String
    public var light: String
    public var motion: String
    public var colours: [String]
    public var velocity: String
    public var tilt: String
    /// Texture inside the tip (`tip.grain`); nil: `none`.
    public var tipGrain: String? = nil
    /// Several dabs per spacing step (`dynamics.count` above 1); nil: `none`.
    public var dabCount: String? = nil
    /// Live reaction-diffusion patterns (`livePatterns`); nil: `none`.
    public var livePatterns: String? = nil
    /// Thin-film iridescence (`iridescence`); nil: `none`.
    public var iridescence: String? = nil
    /// Liquid ferrofluid (`ferro`); nil: `none`.
    public var ferro: String? = nil
    /// Biopaint mycelial ink (`culture`); nil: `none`.
    public var culture: String? = nil
    /// Echo paint, strokes that repeat themselves (`echo`); nil: `none`.
    public var echo: String? = nil
    /// Gravity paint, strokes that lay gravity wells (`gravity`); nil: `none`.
    public var gravity: String? = nil
    /// Undead paint, strokes that seep back after they are erased or covered (`undead`); nil: `none`.
    public var undead: String? = nil
    /// Shy paint, strokes that move away from later strokes (`shy`); nil: `none`.
    public var shy: String? = nil
    /// Time paint, an eraser that brings back earlier states (`time`); nil: `none`.
    public var time: String? = nil
    /// Infection paint, strokes that spread through other paint (`infection`); nil: `none`.
    public var infection: String? = nil
    /// Elastic paint, strokes that stay springy on a stroke layer (`elastic`); nil: `none`.
    public var elastic: String? = nil
    /// Weathering paint, strokes that go where the surface lets them (`weathering`); nil: `none`.
    public var weathering: String? = nil

    /// Public so hosts outside the module can build one (#747).
    public init(
        id: String,
        name: String,
        kinds: [String],
        tools: [String],
        tipShapes: [String],
        marks: [String],
        surfaces: [String],
        exchange: String,
        reservoir: String,
        grain: String,
        light: String,
        motion: String,
        colours: [String],
        velocity: String,
        tilt: String,
        tipGrain: String? = nil,
        dabCount: String? = nil,
        livePatterns: String? = nil,
        iridescence: String? = nil,
        ferro: String? = nil,
        culture: String? = nil,
        echo: String? = nil,
        gravity: String? = nil,
        undead: String? = nil,
        shy: String? = nil,
        time: String? = nil,
        infection: String? = nil,
        elastic: String? = nil,
        weathering: String? = nil
    ) {
        self.id = id
        self.name = name
        self.kinds = kinds
        self.tools = tools
        self.tipShapes = tipShapes
        self.marks = marks
        self.surfaces = surfaces
        self.exchange = exchange
        self.reservoir = reservoir
        self.grain = grain
        self.light = light
        self.motion = motion
        self.colours = colours
        self.velocity = velocity
        self.tilt = tilt
        self.tipGrain = tipGrain
        self.dabCount = dabCount
        self.livePatterns = livePatterns
        self.iridescence = iridescence
        self.ferro = ferro
        self.culture = culture
        self.echo = echo
        self.gravity = gravity
        self.undead = undead
        self.shy = shy
        self.time = time
        self.infection = infection
        self.elastic = elastic
        self.weathering = weathering
    }
}

private let ALL_COLOURS = ["solid", "dual", "gradient", "effect"]
private let ELLIPSES = ["round", "flat", "chisel"]
public let BRUSH_TIP_SHAPES = ["round", "flat", "chisel", "bristle", "stamp"]
public let BRUSH_MARKS_KINDS = ["continuous", "scatter", "particles", "objects", "antimatter", "scraper", "vortex", "ripple", "portal"]

public let PAINT_PROFILE = BrushHostProfile(id: "paint", name: "Paint editor", kinds: ["mark", "tool"], tools: BRUSH_TOOLS, tipShapes: BRUSH_TIP_SHAPES, marks: BRUSH_MARKS_KINDS, surfaces: ["dry", "wet", "thick"], exchange: "full", reservoir: "full", grain: "full", light: "full", motion: "full", colours: ALL_COLOURS, velocity: "full", tilt: "full", tipGrain: "full", dabCount: "full", livePatterns: "full", iridescence: "full", ferro: "full", culture: "full", echo: "full", gravity: "full", undead: "full", shy: "full", time: "full", infection: "full", elastic: "full", weathering: "full")
public let IMAGE_PROFILE = BrushHostProfile(id: "image", name: "Image editor", kinds: ["mark", "tool"], tools: ["eraser"], tipShapes: ELLIPSES, marks: ["continuous"], surfaces: ["dry"], exchange: "ignored", reservoir: "full", grain: "ignored", light: "none", motion: "none", colours: ["solid", "dual", "gradient"], velocity: "ignored", tilt: "ignored", tipGrain: "ignored", dabCount: "ignored", iridescence: "none")
public let CANVAS_PROFILE = BrushHostProfile(id: "canvas", name: "Canvas", kinds: ["mark"], tools: [], tipShapes: ELLIPSES, marks: ["continuous"], surfaces: ["dry"], exchange: "ignored", reservoir: "none", grain: "full", light: "none", motion: "none", colours: ["solid", "dual", "gradient"], velocity: "ignored", tilt: "full", tipGrain: "ignored", dabCount: "ignored", iridescence: "none")
/// Vector brushstrokes: as canvas, plus wet paint, the Mixer Brush, smudge and blender (#519); light paints as plain colour.
public let VECTOR_PROFILE: BrushHostProfile = {
    var p = CANVAS_PROFILE
    p.id = "vector"
    p.name = "Vector editor"
    p.kinds = ["mark", "tool"]
    p.tools = ["blender", "smudge"]
    p.surfaces = ["dry", "wet"]
    p.reservoir = "full"
    p.light = "ignored"
    return p
}()

/// The built-in profiles, in order.
public let BRUSH_HOST_PROFILES: [BrushHostProfile] = [PAINT_PROFILE, IMAGE_PROFILE, CANVAS_PROFILE, VECTOR_PROFILE]

public struct BrushIssue: Sendable {
    public var facet: String
    public var severity: String
    public var reason: String
    public var fix: String
    var json: JSONValue { ["facet": .string(facet), "severity": .string(severity), "reason": .string(reason), "fix": .string(fix)] }
}

public struct BrushCheck: Sendable {
    public var ok: Bool
    public var issues: [BrushIssue]
    var json: JSONObject { ["ok": .bool(ok), "issues": .array(issues.map(\.json))] }
}

/// What kind of colour a brush paint is.
func brushColourKind(_ paint: JSONValue) -> String {
    if paint.stringValue != nil { return "solid" }
    if let t = paint.objectValue?["type"] { return t == "gradient" ? "gradient" : "effect" }
    return "dual"
}

private func nonZero(_ v: JSONValue?) -> Bool { v != nil && v?.numberValue != 0 }

/// What a brush needs from a host, and what the host does about it.
public func checkBrush(_ brush: Brush, _ profile: BrushHostProfile) -> BrushCheck {
    var issues: [BrushIssue] = []
    let host = profile.name
    func add(_ facet: String, _ severity: String, _ reason: String, _ fix: String) { issues.append(BrushIssue(facet: facet, severity: severity, reason: reason, fix: fix)) }
    func feature(_ support: String, _ used: Bool, _ facet: String, _ what: String, _ fix: String) {
        if !used || support == "full" { return }
        if support == "none" { add(facet, "error", "\(host) can't paint \(what).", fix) } else { add(facet, "warning", "\(host) paints this brush without \(what).", "Nothing to do; or \(fix.prefix(1).lowercased())\(fix.dropFirst())") }
    }
    let kind = brush["kind"]?.stringValue ?? ""
    let list = { (v: [String]) in v.joined(separator: ", ") }
    if !profile.kinds.contains(kind) { add("kind", "error", "\(host) has no \(kind) brushes.", "Use a \(list(profile.kinds)) brush.") } else if kind == "tool", let tool = brush["tool"]?.stringValue, !profile.tools.contains(tool) {
        add("tool", "error", "\(host) has no \(tool) tool.", profile.tools.isEmpty ? "\(host) has no tools; use a mark brush." : "Use one of: \(list(profile.tools)).")
    }
    let shape = brush.path("tip.shape")?.stringValue ?? ""
    if !profile.tipShapes.contains(shape) {
        let image = shape == "stamp" && (brush.path("tip.stamps")?.arrayValue ?? []).contains { $0.stringValue.map(isBrushSourceRef) ?? false }
        add("tip.shape", "error", "\(host) can't lay a \(image ? "stamp tip (image tips are stamps)" : "\(shape) tip").", "Set tip.shape to one of: \(list(profile.tipShapes)).")
    }
    let marks = brush.path("marks.kind")?.stringValue ?? "continuous"
    if !profile.marks.contains(marks) { add("marks", "error", "\(host) can't lay \(marks) marks.", "Use marks \(list(profile.marks)) (remove marks for continuous dabs).") }
    let surface = brush.path("behaviour.surface")?.stringValue ?? "dry"
    if kind == "mark" && !profile.surfaces.contains(surface) { add("behaviour.surface", "error", "\(host) has no \(surface) surface.", "Set behaviour.surface to \(list(profile.surfaces)).") }
    let ex = brush.path("behaviour.exchange")?.objectValue
    feature(profile.reservoir, ex?["reservoir"] != nil, "behaviour.exchange.reservoir", "a Mixer Brush reservoir", "Remove behaviour.exchange.reservoir.")
    feature(profile.exchange, ex?["reservoir"] == nil && (nonZero(ex?["pickup"]) || ex?["dirty"] == .bool(true)), "behaviour.exchange", "picking paint up", "Remove behaviour.exchange.")
    feature(profile.grain, nonZero(brush.path("behaviour.grain")), "behaviour.grain", "paper grain", "Set behaviour.grain to 0.")
    feature(profile.light, nonZero(brush.path("light.amount")), "light", "light paint (glow and spill)", "Remove light (or set light.amount to 0).")
    feature(profile.livePatterns ?? "none", brush["livePatterns"] != nil, "livePatterns", "live reaction-diffusion patterns", "Remove livePatterns.")
    let smartInks = profile.id == "paint" ? "full" : "none"
    feature(smartInks, nonZero(brush.path("fluorescence.amount")), "fluorescence", "UV-fluorescent ink", "Remove fluorescence (or set fluorescence.amount to 0).")
    feature(smartInks, brush.path("thermochromic.hotColor")?.stringValue != nil, "thermochromic", "thermochromic ink", "Remove thermochromic.")
    feature(smartInks, brush["photochromic"] != nil, "photochromic", "photochromic ink", "Remove photochromic.")
    feature(smartInks, brush["hydrochromic"] != nil, "hydrochromic", "hydrochromic ink", "Remove hydrochromic.")
    feature(smartInks, brush["phosphor"] != nil, "phosphor", "glow-in-the-dark paint", "Remove phosphor.")
    feature(smartInks, brush["marbling"] != nil, "marbling", "marbling (drops and combs on a bath)", "Remove marbling.")
    feature(profile.iridescence ?? "none", brush["iridescence"] != nil, "iridescence", "thin-film iridescence", "Remove iridescence.")
    // Glitter lives in the same per-layer film channel as iridescence, so a host that lays film lays glitter.
    feature(profile.iridescence ?? "none", brush["glitter"] != nil, "glitter", "glitter flakes", "Remove glitter.")
    // Flock lies in the film channel too.
    feature(profile.iridescence ?? "none", brush["flock"] != nil, "flock", "flocked velvet", "Remove flock.")
    // Puff paint puffs in the paint editor's heat field, which only the paint host has.
    feature(smartInks, brush["puff"] != nil, "puff", "puff paint", "Remove puff.")
    // Wax melts in the paint editor's heat field too.
    feature(smartInks, brush["encaustic"] != nil, "encaustic", "encaustic wax", "Remove encaustic.")
    feature(profile.surfaces.contains("wet") && profile.light == "full" ? "full" : "none", brush["ghost"] != nil, "ghost", "ghost paint (fading wet colour)", "Remove ghost.")
    feature(profile.id == "paint" ? "full" : "none", brush["mutation"] != nil, "mutation", "mutation paint (agent-answered strokes)", "Remove mutation.")
    feature(profile.ferro ?? "none", nonZero(brush.path("ferro.amount")), "ferro", "ferrofluid spikes and magnets", "Remove ferro (or set ferro.amount to 0).")
    feature(profile.culture ?? "none", brush["culture"] != nil, "culture", "biopaint (mycelial ink)", "Remove culture.")
    feature(profile.echo ?? "none", brush["echo"] != nil, "echo", "echo paint", "Remove echo.")
    feature(profile.gravity ?? "none", brush["gravity"] != nil, "gravity", "gravity paint (wells that pull wet paint)", "Remove gravity.")
    feature(profile.undead ?? "none", brush["undead"] != nil, "undead", "undead paint (strokes that come back)", "Remove undead.")
    feature(profile.shy ?? "none", brush["shy"] != nil, "shy", "shy paint (strokes that move away)", "Remove shy.")
    feature(profile.weathering ?? "none", brush["weathering"] != nil, "weathering", "weathering paint (paint that goes where the surface lets it)", "Remove weathering.")
    feature(profile.elastic ?? "none", brush["elastic"] != nil, "elastic", "elastic paint (strokes that stay springy)", "Remove elastic.")
    feature(profile.infection ?? "none", brush["infection"] != nil, "infection", "infection paint (strokes that spread through other paint)", "Remove infection.")
    feature(profile.time ?? "none", brush["time"] != nil, "time", "time paint (an eraser that brings back earlier states)", "Remove time.")
    if let m = brush["motion"]?.objectValue {
        feature(profile.motion, m["live"] == .bool(true) || nonZero(m["waveSpeed"]) || nonZero(m["cycleDuration"]) || m["fps"] != nil, "motion", "animation", "Remove motion.")
    }
    let d = brush["dynamics"]?.objectValue ?? [:]
    feature(profile.tipGrain ?? "none", brush.path("tip.grain") != nil, "tip.grain", "tip grain", "Remove tip.grain (behaviour.grain textures with the paper instead).")
    feature(profile.dabCount ?? "none", (d["count"]?.numberValue ?? 1) > 1, "dynamics.count", "several dabs per step", "Set dynamics.count to 1.")
    feature(profile.velocity, nonZero(d["velocitySize"]) || nonZero(d["velocityOpacity"]), "dynamics.velocity", "velocity dynamics (its strokes carry no timing)", "Set dynamics.velocitySize and velocityOpacity to 0.")
    feature(profile.tilt, nonZero(d["tiltSize"]) || nonZero(d["tiltRoundness"]) || nonZero(d["tiltOpacity"]), "dynamics.tilt", "tilt dynamics", "Set dynamics.tiltSize, tiltRoundness and tiltOpacity to 0.")
    let colour = brush["colour"]?.objectValue
    if let def = colour?["default"] {
        let k = brushColourKind(def)
        if !profile.colours.contains(k) { add("colour.default", "error", "\(host) can't paint \(k) colours.", "Use a \(list(profile.colours)) colour, or remove colour.default.") }
    }
    var foreign: [String] = []
    for p in colour?["palette"]?.arrayValue ?? [] {
        let k = brushColourKind(p)
        if !profile.colours.contains(k) && !foreign.contains(k) { foreign.append(k) }
    }
    if !foreign.isEmpty { add("colour.palette", "warning", "\(host) skips the palette's \(list(foreign)) colours.", "Nothing to do; or keep to \(list(profile.colours)) colours.") }
    return BrushCheck(ok: !issues.contains { $0.severity == "error" }, issues: issues)
}

/// The brush the host can render: facets it refuses are removed, each reported in `dropped`. A
/// kind or tool the host lacks can't be stripped and stays in `issues`. `ignored: true` also
/// removes what the host paints without (its warnings), for a brush made only of what it uses.
public func degrade(_ brush: Brush, _ profile: BrushHostProfile, ignored: Bool = false) -> JSONObject {
    let before = checkBrush(brush, profile).issues.filter { $0.severity == "error" || ignored }
    var b = brush
    var dropped: [BrushIssue] = []
    func edit(_ key: String, _ fn: (inout JSONObject) -> Void) {
        var o = b[key]?.objectValue ?? [:]
        fn(&o)
        b[key] = .object(o)
    }
    for issue in before {
        switch issue.facet {
        case "tip.shape":
            edit("tip") { t in
                t["shape"] = .string(profile.tipShapes.contains("round") ? "round" : profile.tipShapes[0])
                t["bristle"] = nil
                t["stamps"] = nil
            }
        case "marks":
            b["marks"] = nil
            if b.path("tip.shape") == "stamp" { edit("tip") { t in t["shape"] = "round"; t["stamps"] = nil } }
        case "behaviour.surface":
            edit("behaviour") { o in o["surface"] = nil; o["wet"] = nil; o["thick"] = nil }
            b["ghost"] = nil
            b["livePatterns"] = nil
        case "behaviour.exchange.reservoir":
            edit("behaviour") { o in
                var e = o["exchange"]?.objectValue ?? [:]
                e["reservoir"] = nil
                o["exchange"] = .object(e)
            }
        case "behaviour.exchange": edit("behaviour") { $0["exchange"] = nil }
        case "behaviour.grain": edit("behaviour") { $0["grain"] = nil }
        case "tip.grain": edit("tip") { $0["grain"] = nil }
        case "dynamics.count": edit("dynamics") { $0["count"] = nil }
        case "ghost": b["ghost"] = nil
        case "mutation": b["mutation"] = nil
        case "light": b["light"] = nil
        case "livePatterns": b["livePatterns"] = nil
        case "fluorescence": b["fluorescence"] = nil
        case "thermochromic": b["thermochromic"] = nil
        case "photochromic": b["photochromic"] = nil
        case "hydrochromic": b["hydrochromic"] = nil
        case "phosphor": b["phosphor"] = nil
        case "marbling": b["marbling"] = nil
        case "iridescence": b["iridescence"] = nil
        case "glitter": b["glitter"] = nil
        case "puff": b["puff"] = nil
        case "encaustic": b["encaustic"] = nil
        case "flock": b["flock"] = nil
        case "ferro": b["ferro"] = nil
        case "culture": b["culture"] = nil
        case "echo": b["echo"] = nil
        case "gravity": b["gravity"] = nil
        case "undead": b["undead"] = nil
        case "shy": b["shy"] = nil
        case "time": b["time"] = nil
        case "infection": b["infection"] = nil
        case "elastic": b["elastic"] = nil
        case "weathering": b["weathering"] = nil
        case "motion": b["motion"] = nil
        case "dynamics.velocity": edit("dynamics") { o in o["velocitySize"] = nil; o["velocityOpacity"] = nil }
        case "dynamics.tilt": edit("dynamics") { o in o["tiltSize"] = nil; o["tiltRoundness"] = nil; o["tiltOpacity"] = nil }
        case "colour.default": edit("colour") { $0["default"] = nil }
        case "colour.palette":
            edit("colour") { o in
                let kept = (o["palette"]?.arrayValue ?? []).filter { profile.colours.contains(brushColourKind($0)) }
                o["palette"] = kept.isEmpty ? nil : .array(kept)
            }
        default: continue
        }
        dropped.append(issue)
    }
    if let e = b.path("behaviour.exchange")?.objectValue, e.isEmpty { edit("behaviour") { $0["exchange"] = nil } }
    if let c = b["colour"]?.objectValue, c.isEmpty { b["colour"] = nil }
    let after = checkBrush(b, profile).issues.filter { $0.severity == "error" }
    return ["brush": .object(b), "dropped": .array(dropped.map(\.json)), "issues": .array(after.map(\.json))]
}
