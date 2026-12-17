import Foundation
import PixerateContracts
import PixerateCore
import PixerateRaster

/**
 * The brush model of `@pixerate/editor/brushes`: a facet `Brush` (identity, what it is, and its
 * tip, marks, dynamics, behaviour, light, motion and colour facets) kept as JSON, as files and
 * agents exchange it, and resolved to the flat form the paint engine reads (`resolveBrush`).
 *
 * `BRUSH_FIELDS` maps each facet field to the engine field it sets, for the engines that read it;
 * `migrateBrushV1` reads the same map the other way. The port of `brushes/resolve.ts`.
 */
public typealias Brush = JSONObject

private let ALL = ["dab", "eraser", "mixer", "blender", "smudge", "wet", "impasto", "particle", "bristle", "sticker", "antimatter", "scraper", "vortex", "ripple", "portal"]
/// Engines that pick up and mix paint dab by dab (the exchange ratios apply).
private let EXCHANGE = ["dab", "wet", "impasto"]
/// Engines that lay dabs from the pen dab walker: tip grain, count and flip apply.
private let DABS = ["dab", "eraser", "mixer", "blender", "smudge", "scraper"]
/// Engines that can deposit a thin-film iridescence coat.
private let FILM = ["dab", "mixer", "wet", "impasto", "particle", "bristle", "vortex"]
/// Flock lies in the film channel but a vortex only swirls it, so every film engine but vortex.
private let FLOCK = ["dab", "mixer", "wet", "impasto", "particle", "bristle"]
/// Engines whose strokes seed biopaint spores: a vortex warps paint already down and carries none.
private let CULTURE_ENGINES = ["dab", "mixer", "wet", "impasto", "particle", "bristle"]

/// One facet field and the engine field it sets.
struct BrushField: Sendable {
    /// Dot path in the facet brush.
    let facet: String
    /// Dot path in the resolved brush.
    let engine: String
    /// The engines that read it.
    let engines: [String]
    /// When the two forms differ: facet value → engine value, and back.
    var map: FieldMap?
    /// Read only on these tip shapes.
    var shapes: [String]?
    /// Read only with these marks kinds.
    var marks: [String]?
}

typealias FieldMap = (toEngine: @Sendable (JSONValue) -> JSONValue, toFacet: @Sendable (JSONValue) -> JSONValue?)

/// `dirty` is the Mixer Brush's `!cleanEachStroke`.
private let NOT: FieldMap = (
    { .bool(!($0.boolValue ?? false)) },
    { .bool(!($0.boolValue ?? false)) }
)
/// Textured particle dots: refs in the facet; the editor's stamps are bare in the engine.
private let EDITOR_STAMPS: FieldMap = (
    { v in
        .array((v.arrayValue ?? []).compactMap { r -> JSONValue? in
            guard let ref = r.stringValue else { return nil }
            if parseStickerRef(ref) == nil { return nil }
            if let stamp = editorStampOf(ref) { return .string(stamp) }
            return ref.contains(":") ? .string(ref) : nil
        })
    },
    { v in .array((v.arrayValue ?? []).map { s in let t = s.stringValue ?? ""; return .string(t.contains(":") ? t : "editor:\(t)") }) }
)
/// A continuous stamp tip lays one sticker: the first of `tip.stamps`.
private let ONE_STAMP: FieldMap = (
    { v in v.arrayValue?.first ?? .null },
    { v in v == .null || v == .bool(false) || v == .string("") ? nil : .array([v]) }
)
/// Live reaction-diffusion patterns (`livePatterns`): sparse facet ↔ normalized engine settings.
private let LIVE_PATTERNS_MAP: FieldMap = (
    { v in
        guard let o = v.objectValue else { return .null }
        return normalizeLivePatterns(o, DEFAULT_LIVE_PATTERNS).json
    },
    { v in
        guard let r = v.objectValue else { return nil }
        let pattern = isLivePatternKind(r["pattern"]?.stringValue) ? r["pattern"]!.stringValue! : DEFAULT_LIVE_PATTERNS.pattern
        let preset = LIVE_PATTERN_PRESETS[pattern] ?? LIVE_PATTERN_PRESETS["spots"]!
        var out = JSONObject()
        out["pattern"] = .string(pattern)
        if let feed = r["feed"]?.numberValue, feed != preset.feed { out["feed"] = .number(feed) }
        if let kill = r["kill"]?.numberValue, kill != preset.kill { out["kill"] = .number(kill) }
        if let scale = r["scale"]?.numberValue, scale != DEFAULT_LIVE_PATTERNS.scale { out["scale"] = .number(scale) }
        if let contrast = r["contrast"]?.numberValue, contrast != DEFAULT_LIVE_PATTERNS.contrast { out["contrast"] = .number(contrast) }
        if let secondColor = r["secondColor"]?.stringValue, !secondColor.isEmpty { out["secondColor"] = .string(secondColor) }
        if let relief = r["relief"]?.numberValue, relief != DEFAULT_LIVE_PATTERNS.relief { out["relief"] = .number(relief) }
        return .object(out)
    }
)

private func f(_ facet: String, _ engine: String, _ engines: [String] = ALL, map: FieldMap? = nil, shapes: [String]? = nil, marks: [String]? = nil) -> BrushField {
    BrushField(facet: facet, engine: engine, engines: engines, map: map, shapes: shapes, marks: marks)
}

private func each(_ facetPrefix: String, _ enginePrefix: String, _ keys: [String], _ engines: [String] = ALL) -> [BrushField] {
    keys.map { f("\(facetPrefix).\($0)", "\(enginePrefix).\($0)", engines) }
}

/// Every facet field and where it lands in the resolved brush.
let BRUSH_FIELDS: [BrushField] = {
    var out: [BrushField] = []
    out += each("tip", "tip", ["size", "hardness", "spacing", "angle", "roundness", "opacity", "flow", "blend"])
    out += each("dynamics", "tip", ["smoothing", "pressureSize", "pressureOpacity"])
    out.append(f("dynamics.pressureSmoothing", "pressureSmoothing"))
    out.append(f("dynamics.rotation", "rotation"))
    out += each("dynamics", "dynamics", ["minSize", "pressureFlow", "tiltSize", "tiltRoundness", "tiltOpacity", "velocitySize", "velocityOpacity", "sizeJitter", "angleJitter", "opacityJitter", "scatter"])
    out.append(f("dynamics.count", "dynamics.count", DABS))
    out.append(f("dynamics.flip", "dynamics.flip", DABS))
    out.append(f("tip.grain", "tipGrain", DABS))
    out.append(f("behaviour.grain", "grain"))
    out += each("light", "light", ["amount", "pressure"])
    out += each("fluorescence", "fluorescence", ["amount", "invisible"])
    out += each("thermochromic", "thermochromic", ["hotColor", "threshold"])
    out += each("photochromic", "photochromic", ["uvColor", "threshold"], CHROMIC_ENGINES)
    out += each("hydrochromic", "hydrochromic", ["wetColor", "threshold"], CHROMIC_ENGINES)
    out += each("phosphor", "phosphor", ["color", "amount"], CHROMIC_ENGINES)
    out += each("marbling", "marbling", ["action", "tines", "spacing", "strength"], CHROMIC_ENGINES)
    out += each("iridescence", "iridescence", ["thickness", "pressureToThickness", "ior", "contour", "settle"], FILM)
    out += each("glitter", "glitter", ["amount", "size", "holographic"], FILM)
    out += each("puff", "puff", ["expansion", "threshold", "foam", "instant", "style"], ["impasto"])
    out += each("encaustic", "encaustic", ["melt", "flow", "blend"], ["impasto"])
    out += each("flock", "flock", ["pile", "sheen", "crush"], FLOCK)
    out += each("ferro", "ferro", ["amount", "wavelength", "threshold"])
    out += each("culture", "culture", ["species", "reach", "branching", "wander", "appetite", "digest", "fuse", "thickness", "glow"], CULTURE_ENGINES)
    out += each("echo", "echo", ["count", "delay", "decay", "dx", "dy", "rotate", "scale"], ECHO_ENGINES)
    out += each("gravity", "gravity", ["mass", "reach", "sign", "override"], GRAVITY_ENGINES)
    out += each("undead", "undead", ["rise", "fade", "lives", "chaos"], UNDEAD_ENGINES)
    out += each("shy", "shy", ["reach", "speed", "recover", "afraid", "falloff"], SHY_ENGINES)
    out += each("infection", "infection", ["rate", "jump", "strength", "reach", "chaos"], UNDEAD_ENGINES)
    out += each("elastic", "elastic", ["tension", "damping", "pins"], SHY_ENGINES)
    out += each("weathering", "weathering", ["recess", "ridge", "metal"], SHY_ENGINES)
    out += each("time", "time", ["depth", "pressure"], ["eraser"])
    out.append(f("behaviour.exchange.pickup", "behavior.pickup", EXCHANGE))
    out.append(f("behaviour.exchange.mix", "behavior.mix", EXCHANGE))
    out.append(f("behaviour.exchange.dirty", "behavior.dirty", EXCHANGE))
    out.append(f("behaviour.mixing", "behavior.mixing", EXCHANGE))
    out.append(f("behaviour.exchange.pickup", "mixer.wet", ["mixer"]))
    out.append(f("behaviour.exchange.mix", "mixer.mix", ["mixer"]))
    out.append(f("behaviour.exchange.dirty", "mixer.cleanEachStroke", ["mixer"], map: NOT))
    out.append(f("behaviour.mixing", "mixer.mixing", ["mixer"]))
    out.append(f("behaviour.exchange.reservoir.load", "mixer.load", ["mixer"]))
    out.append(f("behaviour.exchange.reservoir.refill", "mixer.loadEachStroke", ["mixer"]))
    out.append(f("behaviour.exchange.reservoir.loadsColour", "loadsColor", ["mixer"]))
    out.append(f("behaviour.strength", "blender.strength", ["blender"]))
    out.append(f("behaviour.distance", "blender.distance", ["blender"]))
    out.append(f("behaviour.mixing", "blender.mixing", ["blender"]))
    out.append(f("behaviour.strength", "smudge.strength", ["smudge"]))
    out.append(f("behaviour.length", "smudge.length", ["smudge"]))
    out.append(f("behaviour.mixing", "smudge.mixing", ["smudge"]))
    out.append(f("behaviour.strength", "wet.strength", ["wet"]))
    out += each("behaviour.wet", "wet", ["medium", "water", "pigment", "body", "rewet", "load", "thinner"], ["wet"])
    out.append(f("livePatterns", "livePatterns", ["wet"], map: LIVE_PATTERNS_MAP))
    out += each("ghost", "ghost", ["linger", "smear"], ["wet"])
    out += each("mutation", "mutation", ["settle", "patience", "fade"], ["dab", "wet", "impasto", "particle", "bristle"])
    out.append(f("behaviour.thick.applicator", "impasto.tool", ["impasto"]))
    out += each("behaviour.thick", "impasto", ["thickness", "sculpt", "gloss", "metallic", "reflection", "refraction", "load", "thinner", "drag", "rim", "clarity"], ["impasto"])
    out.append(f("marks.physics", "particle.kind", ["particle"]))
    out += each("marks", "particle", ["render", "count", "size", "spread", "stiffness", "damping", "speed", "gravity", "life", "interval", "ribbonFill", "ribbonPairs", "waveAmplitude", "waveLength", "wavePhaseJitter"], ["particle"])
    out.append(f("marks.stampOrder", "particle.dotTextureOrder", ["particle"]))
    out.append(f("marks.stampRotation", "particle.dotRotation", ["particle"]))
    out.append(f("tip.stamps", "particle.dotTextures", ["particle"], map: EDITOR_STAMPS, shapes: ["stamp"]))
    out.append(f("motion.waveSpeed", "particle.waveSpeed", ["particle"]))
    out.append(f("motion.cycleDuration", "cycle.duration", ECHO_ENGINES))
    out.append(f("motion.cycleTurns", "cycle.turns", ECHO_ENGINES))
    out.append(f("tip.stamps", "sticker.stamps", ["sticker"], shapes: ["stamp"]))
    out.append(f("tip.stamps", "stamp", ["dab"], map: ONE_STAMP, shapes: ["stamp"]))
    out.append(f("marks.density", "spray.density", ["dab"], marks: ["scatter"]))
    out.append(f("marks.size", "spray.size", ["dab"], marks: ["scatter"]))
    out += each("marks", "sticker", ["density", "sizeJitter", "rotationJitter", "scatter", "frameMode"], ["sticker"])
    out.append(f("marks.colourJitter", "sticker.colorJitter", ["sticker"]))
    out += each("marks", "antimatter", ["blastRadius", "blastSpacing", "threshold", "invert", "invertMode", "scorch", "annihilate", "sparks", "sparkReach", "crater", "duration"], ["antimatter"])
    out += each("marks", "scraper", ["depth", "sharpness"], ["scraper"])
    out += ["reach", "turns", "pull", "direction", "ink", "duration"].map { f("marks.\($0)", "vortex.\($0)", ["vortex", "wet"], marks: ["vortex"]) }
    out += each("marks", "ripple", ["reach", "amplitude", "wavelength", "damping", "sheen", "duration"], ["ripple"])
    out += each("tip.bristle", "bristle", ["count", "stiffness", "splay", "thickness", "load", "jitter"], ["bristle"])
    return out
}()

/// The wet tool each wet-layer tool brush is.
let WET_TOOL_OF: [(String, String)] = [("water", "water"), ("dryer", "dry"), ("blow", "blow"), ("blot", "blot"), ("wet-blend", "blend"), ("wet-drag", "smudge")]

func getPath(_ o: JSONValue, _ path: String) -> JSONValue? {
    var v: JSONValue? = o
    for k in path.split(separator: ".") {
        guard let obj = v?.objectValue else { return nil }
        v = obj[String(k)]
    }
    return v
}

func setPath(_ o: inout JSONObject, _ path: String, _ value: JSONValue) {
    let keys = path.split(separator: ".").map(String.init)
    func set(_ node: inout JSONObject, _ i: Int) {
        let k = keys[i]
        if i == keys.count - 1 {
            node[k] = value
            return
        }
        var child = node[k]?.objectValue ?? [:]
        set(&child, i + 1)
        node[k] = .object(child)
    }
    set(&o, 0)
}

extension JSONObject {
    /// `brush.<a>.<b>` as JSON.
    func path(_ p: String) -> JSONValue? { getPath(.object(self), p) }
}

/**
 * The engine that renders a brush: tools by what they do; marks by how they are laid (particles,
 * objects), the tip (bristle), the surface (thick, wet) and the paint exchange (a reservoir makes
 * a Mixer Brush); everything else paints dabs.
 */
public func resolveEngine(_ brush: Brush) -> String {
    if brush["kind"]?.stringValue == "tool" {
        let tool = brush["tool"]?.stringValue
        return tool == "eraser" || tool == "blender" || tool == "smudge" ? tool! : tool == "knife" ? "impasto" : "wet"
    }
    let marks = brush.path("marks.kind")?.stringValue
    let surface = brush.path("behaviour.surface")?.stringValue
    if marks == "vortex" { return surface == "wet" ? "wet" : "vortex" }
    if marks == "ripple" { return "ripple" }
    if marks == "particles" { return "particle" }
    if marks == "objects" { return "sticker" }
    if marks == "antimatter" { return "antimatter" }
    if marks == "scraper" { return "scraper" }
    if marks == "portal" { return "portal" }
    if brush.path("tip.shape")?.stringValue == "bristle" { return "bristle" }
    if surface == "thick" { return "impasto" }
    if surface == "wet" { return "wet" }
    if brush.path("behaviour.exchange.reservoir") != nil { return "mixer" }
    return "dab"
}

private let VARIETY_CATEGORY: [String: String] = ["pencil": "pencil", "pastel": "pastel", "soft-pastel": "pastel", "oil-pastel": "pastel", "crayon": "pastel", "chalk": "pastel", "charcoal": "charcoal", "airbrush": "airbrush", "marker": "marker"]
private let MEDIUM_CATEGORY: [String: String] = ["paint": "paint", "ink": "ink", "dry": "pencil", "spray": "airbrush"]

/// The wet medium a wet brush paints: `behaviour.wet.medium`, else its variety when that is a wet medium.
public func resolveWetMedium(_ brush: Brush) -> String? {
    if let m = brush.path("behaviour.wet.medium")?.stringValue { return m }
    if let v = brush["variety"]?.stringValue, WET_MEDIA.contains(v) { return v }
    return nil
}

/// The library category a brush is grouped under.
public func resolveCategory(_ brush: Brush, _ engineIn: String? = nil) -> String {
    let engine = engineIn ?? resolveEngine(brush)
    if brush["kind"]?.stringValue == "tool" {
        let tool = brush["tool"]?.stringValue
        return tool == "eraser" || tool == "blender" || tool == "smudge" ? tool! : tool == "knife" ? "smudge" : "wet-tool"
    }
    if (brush.path("light.amount")?.numberValue ?? 0) > 0 { return "light" }
    switch engine {
    case "particle": return "procedural"
    case "sticker": return "sticker"
    case "scraper": return "eraser"
    case "bristle": return "bristle"
    case "impasto": return "impasto"
    case "wet": return resolveWetMedium(brush) == "oil" ? "oil" : "watercolor"
    case "mixer": return "mixer"
    default:
        if let v = brush["variety"]?.stringValue, let c = VARIETY_CATEGORY[v] { return c }
        if let m = brush["medium"]?.stringValue, let c = MEDIUM_CATEGORY[m] { return c }
        return "custom"
    }
}

/**
 * What a paint does (`PAINT_FAMILIES`): the brush's own `family` when it names one, else derived
 * from its facets (see `resolveFamily` in the TypeScript core). Tools and scrapers have none.
 */
public func resolveFamily(_ brush: Brush, _ engineIn: String? = nil) -> String? {
    let engine = engineIn ?? resolveEngine(brush)
    if brush["kind"]?.stringValue == "tool" || engine == "scraper" { return nil }
    if let f = brush["family"]?.stringValue, PAINT_FAMILIES.contains(f) { return f }
    if brush["marbling"] != nil { return "ink" }
    let marks = brush.path("marks.kind")?.stringValue
    if marks == "antimatter" || marks == "vortex" || marks == "ripple" || marks == "portal" || brush["gravity"] != nil { return "volatile" }
    if brush["ghost"] != nil || brush["undead"] != nil || (brush.path("fluorescence.amount")?.numberValue ?? 0) > 0 { return "ethereal" }
    if brush["thermochromic"] != nil || brush["photochromic"] != nil || brush["hydrochromic"] != nil || brush["ferro"] != nil || brush["puff"] != nil || brush["encaustic"] != nil { return "reactive" }
    if brush["culture"] != nil || brush["mutation"] != nil || brush["livePatterns"] != nil || brush["shy"] != nil || brush["infection"] != nil || brush["elastic"] != nil { return "living" }
    if brush["iridescence"] != nil { return "iridescent" }
    if brush["glitter"] != nil { return "metallic" }
    if (brush.path("light.amount")?.numberValue ?? 0) > 0 || brush["phosphor"] != nil { return "glow" }
    if engine == "sticker" { return "stickers" }
    if engine == "particle" { return "strands" }
    if engine == "impasto" { return ((brush.path("behaviour.thick.metallic")?.numberValue ?? 0) > 0 || (brush.path("behaviour.thick.reflection")?.numberValue ?? 0) > 0) ? "metallic" : "thick" }
    let medium = brush["medium"]?.stringValue
    if marks == "scatter" || medium == "spray" { return "spray" }
    if medium == "dry" { return "dry" }
    if medium == "ink" { return "ink" }
    return "wet"
}

/**
 * The flat engine form of a brush. Missing fields take the engine's defaults, and every value is
 * clamped into range, so any brush resolves.
 */
public func resolveBrush(_ brush: Brush, builtin: Bool = false) -> PaintBrush {
    let engine = resolveEngine(brush)
    var input: JSONObject = ["id": brush["id"] ?? .null, "name": brush["name"] ?? .null, "category": .string(resolveCategory(brush, engine)), "engine": .string(engine)]
    if let family = resolveFamily(brush, engine) { input["family"] = .string(family) }
    let shape = brush.path("tip.shape")?.stringValue ?? ""
    let marksKind = brush.path("marks.kind")?.stringValue ?? "continuous"
    for field in BRUSH_FIELDS {
        if !field.engines.contains(engine) || (field.shapes.map { !$0.contains(shape) } ?? false) || (field.marks.map { !$0.contains(marksKind) } ?? false) { continue }
        if let v = brush.path(field.facet) { setPath(&input, field.engine, field.map?.toEngine(v) ?? v) }
    }
    // Spray marks: the dab engine with droplets.
    if engine == "dab" && marksKind == "scatter" { input["spray"] = .object(input["spray"]?.objectValue ?? [:]) }
    if marksKind == "vortex" { input["vortex"] = .object(input["vortex"]?.objectValue ?? [:]) }
    if marksKind == "ripple" { input["ripple"] = .object(input["ripple"]?.objectValue ?? [:]) }
    if brush["iridescence"] != nil && FILM.contains(engine) { input["iridescence"] = .object(input["iridescence"]?.objectValue ?? [:]) }
    if brush["glitter"] != nil && FILM.contains(engine) { input["glitter"] = .object(input["glitter"]?.objectValue ?? [:]) }
    if brush["puff"] != nil && brush["kind"]?.stringValue != "tool" && engine == "impasto" { input["puff"] = .object(input["puff"]?.objectValue ?? [:]) }
    if brush["encaustic"] != nil && brush["kind"]?.stringValue != "tool" && engine == "impasto" { input["encaustic"] = .object(input["encaustic"]?.objectValue ?? [:]) }
    if brush["flock"] != nil && brush["kind"]?.stringValue != "tool" && FLOCK.contains(engine) { input["flock"] = .object(input["flock"]?.objectValue ?? [:]) }
    if engine == "wet" {
        let tool = brush["kind"]?.stringValue == "tool" ? WET_TOOL_OF.first { $0.0 == brush["tool"]?.stringValue }?.1 : marksKind == "vortex" ? "vortex" : "paint"
        setPath(&input, "wet.tool", tool.map { .string($0) } ?? .null)
        if let medium = resolveWetMedium(brush) { setPath(&input, "wet.medium", .string(medium)) }
        if brush["ghost"] != nil && tool == "paint" { input["ghost"] = .object(input["ghost"]?.objectValue ?? [:]) }
    }
    if brush["mutation"] != nil && ["dab", "wet", "impasto", "particle", "bristle"].contains(engine) && (engine != "wet" || brush["kind"]?.stringValue != "tool") {
        input["mutation"] = .object(brush["mutation"]?.objectValue ?? [:])
    }
    if brush["culture"] != nil && brush["kind"]?.stringValue != "tool" && CULTURE_ENGINES.contains(engine) {
        input["culture"] = .object(brush["culture"]?.objectValue ?? [:])
    }
    if brush["echo"] != nil && brush["kind"]?.stringValue != "tool" && ECHO_ENGINES.contains(engine) {
        input["echo"] = .object(brush["echo"]?.objectValue ?? [:])
    }
    if brush["gravity"] != nil && brush["kind"]?.stringValue != "tool" && GRAVITY_ENGINES.contains(engine) {
        input["gravity"] = .object(brush["gravity"]?.objectValue ?? [:])
    }
    if brush["undead"] != nil && brush["kind"]?.stringValue != "tool" && UNDEAD_ENGINES.contains(engine) {
        input["undead"] = .object(brush["undead"]?.objectValue ?? [:])
    }
    if brush["shy"] != nil && brush["kind"]?.stringValue != "tool" && SHY_ENGINES.contains(engine) {
        input["shy"] = .object(brush["shy"]?.objectValue ?? [:])
    }
    if brush["infection"] != nil && brush["kind"]?.stringValue != "tool" && UNDEAD_ENGINES.contains(engine) {
        input["infection"] = .object(brush["infection"]?.objectValue ?? [:])
    }
    if brush["weathering"] != nil && brush["kind"]?.stringValue != "tool" && SHY_ENGINES.contains(engine) {
        input["weathering"] = .object(brush["weathering"]?.objectValue ?? [:])
    }
    if brush["elastic"] != nil && brush["kind"]?.stringValue != "tool" && SHY_ENGINES.contains(engine) {
        input["elastic"] = .object(brush["elastic"]?.objectValue ?? [:])
    }
    if brush["time"] != nil && brush["kind"]?.stringValue == "tool" && engine == "eraser" {
        input["time"] = .object(brush["time"]?.objectValue ?? [:])
    }
    // The palette knife tool: an impasto knife that carries no paint, so it only moves what is down.
    let knife = brush["kind"]?.stringValue == "tool" && brush["tool"]?.stringValue == "knife"
    if knife {
        setPath(&input, "impasto.tool", "knife")
        setPath(&input, "impasto.load", 0)
    }
    // Blenders, smudges, scrapers, ripples and the knife only work on paint already down; portals lay none.
    if engine == "blender" || engine == "smudge" || engine == "scraper" || engine == "ripple" || engine == "portal" || knife { input["loadsColor"] = false }
    if let paint = brush.path("colour.default"), paint.objectValue?["type"] == "gradient" { input["paint"] = paint }
    if builtin { input["builtin"] = true }
    return normalizePaintBrush(input)
}
