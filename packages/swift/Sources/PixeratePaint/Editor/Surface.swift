import Foundation
import PixerateCore
import PixerateRaster

/**
 * Surfaces (`paint-editor/surface.ts`, #967, #959): what a painting is on, beyond the paper's
 * numbers. A surface names a ground (`id`, `name`, `family`, `tier`); the paper stays as it is and
 * is the surface's ground. Keys this version does not know are rule settings of a later version,
 * kept and written back as read.
 *
 * Not to be confused with `BrushHostProfile.surfaces` (the media kinds a host paints) nor with a
 * layer's raster `TiledSurface`.
 */

/// Surface families, ordinary to strange.
public let SURFACE_FAMILIES = ["grounded", "field", "rule", "time"]

/// Each family's tier: 1 (ordinary) .. 4 (strange).
public let SURFACE_TIERS: [String: Int] = ["grounded": 1, "field": 2, "rule": 3, "time": 4]

public let MAX_SURFACE_TIER = 4
public let MAX_SURFACE_ID = 64
public let MAX_SURFACE_NAME = 120

/// The surface of a painting. `rules` holds every other key, in the order read.
public struct PaintSurface: Equatable, Sendable {
    public var id: String
    public var name: String
    public var family: String
    /// 1 (ordinary) .. 4 (strange).
    public var tier: Int
    /// Rule settings this version does not model, kept as read.
    public var rules: JSONObject

    public init(id: String, name: String, family: String, tier: Int, rules: JSONObject = JSONObject()) {
        self.id = id
        self.name = name
        self.family = family
        self.tier = tier
        self.rules = rules
    }

    /// The surface as JSON, in the TS key order.
    public var json: JSONObject {
        var o: JSONObject = ["id": .string(id), "name": .string(name), "family": .string(family), "tier": .number(Double(tier))]
        for (k, v) in rules { o[k] = v }
        return o
    }
}

/// A surface of the catalog: the surface and the paper preset that is its ground.
public struct SurfacePreset: Equatable, Sendable {
    public var id: String
    public var name: String
    public var family: String
    public var tier: Int
    /// The paper preset (`PAPER_LIBRARY`) under it.
    public var paper: String
    public var description: String
    /// What it sets besides the paper preset (`paper`, `uvLight`, `age`, `symmetry`, and `magnets`
    /// at fractions `u`, `v` of the canvas), as in `surface.ts`.
    public var settings: JSONObject? = nil

    public var json: JSONObject {
        var o: JSONObject = ["id": .string(id), "name": .string(name), "family": .string(family), "tier": .number(Double(tier)), "paper": .string(paper), "description": .string(description)]
        if let settings { o["settings"] = .object(settings) }
        return o
    }
}

private func groundedSurface(_ p: PaperSettings) -> SurfacePreset {
    SurfacePreset(id: p.preset, name: p.name, family: "grounded", tier: 1, paper: p.preset, description: "\(p.name): the paper on its own, with no fields or rules.")
}

/// Grounds built from canvas fields: a paper with light, ageing, symmetry or magnets that come with it.
private let FIELD_SURFACES: [SurfacePreset] = [
    SurfacePreset(
        id: "magnet-slab", name: "Magnet slab", family: "field", tier: 2, paper: "gesso",
        description: "A grey gesso slab with a strong magnet under its centre: ferrofluid paint is pulled into spikes around it.",
        settings: ["paper": ["color": "#8f9296", "shading": 0.3], "magnets": [["u": 0.5, "v": 0.5, "strength": 1, "radius": 240]]]
    ),
    SurfacePreset(
        id: "blacklight-board", name: "Blacklight board", family: "field", tier: 2, paper: "smooth",
        description: "A black board under UV light: daylight paint all but disappears and fluorescent ink glows.",
        settings: ["paper": ["color": "#16151c"], "uvLight": ["on": true, "strength": 1.2, "ambient": 0.1]]
    ),
    SurfacePreset(
        id: "darkroom", name: "Darkroom", family: "field", tier: 2, paper: "smooth",
        description: "A black board in a room with the lights off: only paint that gives light shows, glow-in-the-dark paint and light paint.",
        settings: ["paper": ["color": "#0b0b0f"], "roomLight": ["level": 0]]
    ),
    SurfacePreset(
        id: "old-master-panel", name: "Old master panel", family: "field", tier: 2, paper: "gesso",
        description: "A gesso panel seen two centuries on: yellowed varnish, craquelure and faded pigment over whatever is painted (a preview; bake_age makes it paint).",
        settings: ["paper": ["color": "#efe4cc"], "age": ["years": 200, "varnish": 0.7, "cracks": 0.6, "fading": 0.4, "dust": 0.3]]
    ),
    SurfacePreset(
        id: "kaleidoscope-card", name: "Kaleidoscope card", family: "field", tier: 2, paper: "cartridge",
        description: "Cartridge paper under a kaleidoscope: every stroke paints eight mirrored copies around the centre.",
        settings: ["symmetry": ["mode": "kaleidoscope", "segments": 8, "mirror": true, "rotation": 0]]
    ),
    SurfacePreset(
        id: "hotplate", name: "Hotplate", family: "field", tier: 2, paper: "gesso",
        description: "A gesso slab over a hotplate kept warm at its centre: wet paint dries where it is hot, thermochromic paint changes colour, and the warmth spreads out as time passes.",
        settings: ["paper": ["color": "#d9cdbd"], "heat": [["u": 0.5, "v": 0.5, "radius": 160, "temperature": 0.9]]]
    ),
    SurfacePreset(
        id: "slanted-easel", name: "Slanted easel", family: "field", tier: 2, paper: "cold-pressed",
        description: "Watercolour paper on an easel slanted 20° towards you: wet washes run down towards the bottom edge, and a tablet’s own tilt adds to the slant.",
        settings: ["tilt": ["angle": 20, "direction": 0], "water": ["viscosity": 0.08, "evaporation": 0.15]]
    ),
    SurfacePreset(
        id: "whirlpool-basin", name: "Whirlpool basin", family: "field", tier: 2, paper: "smooth",
        description: "A shallow basin with a slow whirlpool in it: wet paint on every layer is carried round the centre of the canvas while it is wet.",
        settings: ["flow": ["kind": "swirl", "strength": 0.6, "clockwise": true], "water": ["viscosity": 0.08, "evaporation": 0.15]]
    ),
    SurfacePreset(
        id: "rolling-hills", name: "Rolling hills", family: "field", tier: 2, paper: "rough-watercolor",
        description: "Rough paper laid over low rolling hills: wet washes run off the rises and pool in the hollows between them.",
        settings: ["terrain": ["kind": "hills", "depth": 0.7, "scale": 96, "seed": 3], "water": ["viscosity": 0.08, "evaporation": 0.15]]
    ),
    SurfacePreset(
        id: "lodestone-board", name: "Lodestone board", family: "field", tier: 2, paper: "cold-pressed",
        description: "Watercolour paper over two lodestones: every wet wash drifts towards them and gathers round them, like iron filings, not only ferrofluid paint.",
        settings: [
            "magnets": [["u": 0.3, "v": 0.5, "strength": 1, "radius": 120], ["u": 0.7, "v": 0.5, "strength": -1, "radius": 120]],
            "magnetism": ["strength": 0.8],
        ]
    ),
]

/// Surfaces that act on the paint as time passes (#965).
private let TIME_SURFACES: [SurfacePreset] = [
    SurfacePreset(
        id: "thirsty-blotter", name: "Thirsty blotter", family: "time", tier: 4, paper: "cold-pressed",
        description: "A blotter that drinks the water out of wet paint: washes dry fast where they land and barely spread.",
        settings: ["paper": ["color": "#efe8f2"], "clock": ["drink": 0.4]]
    ),
    SurfacePreset(
        id: "honey-board", name: "Honey board", family: "time", tier: 4, paper: "hot-pressed",
        description: "Time runs slowly on this ground: wet paint flows and dries at a quarter of its usual pace, so there is long to work into it.",
        settings: ["paper": ["color": "#f6ecd2"], "clock": ["rate": 0.25]]
    ),
    SurfacePreset(
        id: "quickening-ground", name: "Quickening ground", family: "time", tier: 4, paper: "rough-watercolor",
        description: "Time runs fast on this ground: wet paint blooms, runs and dries at three times its usual pace.",
        settings: ["clock": ["rate": 3]]
    ),
    SurfacePreset(
        id: "healing-gesso", name: "Healing gesso", family: "time", tier: 4, paper: "gesso",
        description: "A ground that heals: paint scraped or erased off it creeps back over the next ground hours, until the scar is gone.",
        settings: ["memory": ["halfLife": 1, "show": 1]]
    ),
    SurfacePreset(
        id: "palimpsest-vellum", name: "Palimpsest vellum", family: "time", tier: 4, paper: "hot-pressed",
        description: "Vellum that remembers: erased strokes surface again as faint ghosts beneath the new work, as they do while the painting is closed.",
        settings: ["paper": ["color": "#f1e6cf"], "memory": ["halfLife": 6, "show": 0.35, "whileClosed": true]]
    ),
    SurfacePreset(
        id: "mould-linen", name: "Mould linen", family: "time", tier: 4, paper: "fine-linen",
        description: "A living ground: mould rises out of the linen as ground hours pass and threads through the paint, eating and carrying its colour, as it does while the painting is closed.",
        settings: ["life": ["spores": 2, "growth": 120, "size": 16, "color": "#5d6b3c", "appetite": 0.8, "digest": 0.2, "whileClosed": true]]
    ),
]

/// Surfaces whose rules change how every stroke is laid (#964).
private let RULE_SURFACES: [SurfacePreset] = [
    SurfacePreset(
        id: "whirl-card", name: "Whirl card", family: "rule", tier: 3, paper: "cartridge",
        description: "Cartridge paper that twists every stroke round its centre as it is laid: straight lines come out as spirals.",
        settings: ["warp": ["kind": "twist", "strength": 0.6]]
    ),
    SurfacePreset(
        id: "hall-of-mirrors", name: "Hall of mirrors", family: "rule", tier: 3, paper: "smooth",
        description: "A mirrored board: every stroke is painted four times, reflected across both centre lines, with or without the symmetry guide.",
        settings: ["mirrors": ["mode": "dual", "rotation": 0]]
    ),
    SurfacePreset(
        id: "waxed-board", name: "Waxed board", family: "rule", tier: 3, paper: "smooth",
        description: "A board rubbed with wax: full-strength paint takes, but thin strokes, soft edges and glazes bead up into droplets and lift between them.",
        settings: ["deposit": ["pattern": "even", "repel": 0.6, "bead": 4]]
    ),
    SurfacePreset(
        id: "patchy-gesso", name: "Patchy gesso", family: "rule", tier: 3, paper: "gesso",
        description: "Unevenly primed gesso that takes paint in patches: every stroke goes on thick in places and thin in others.",
        settings: ["deposit": ["pattern": "noise", "low": 0.25, "scale": 48]]
    ),
]

/// A surface heat source's radius (px) and centre temperature when not given (#963).
public let DEFAULT_SURFACE_HEAT_RADIUS: Double = 64
public let DEFAULT_SURFACE_HEAT_TEMPERATURE: Double = 0.8
/// The most heat sources one surface holds.
public let MAX_SURFACE_HEAT_SOURCES = 16

/// Checks heat sources a surface is given and fills in their defaults; throws the first problem
/// with how to fix it (`normalizeSurfaceHeat` in `surface.ts`).
public func normalizeSurfaceHeat(_ input: JSONValue) throws -> [HeatSource] {
    guard let list = input.arrayValue else { throw PaintEditorError("heat must be a list of { x, y, radius?, temperature? }.") }
    if list.count > MAX_SURFACE_HEAT_SOURCES { throw PaintEditorError("heat has \(list.count) sources; a surface holds at most \(MAX_SURFACE_HEAT_SOURCES).") }
    return try list.enumerated().map { i, v in
        let h = v.objectValue
        guard let h, let x = h["x"]?.finite, let y = h["y"]?.finite else { throw PaintEditorError("heat[\(i)] needs finite x and y in document pixels.") }
        func given(_ k: String) -> JSONValue? {
            if let v = h[k], v != .null { return v }
            return nil
        }
        let radius: Double
        if let r = given("radius") {
            guard let n = r.finite, n >= 1, n <= 512 else { throw PaintEditorError("heat[\(i)]: radius \(r.numberValue.map(jsText) ?? jsTemplate(r)) is out of range; use 1..512 px.") }
            radius = n
        } else { radius = DEFAULT_SURFACE_HEAT_RADIUS }
        let temperature: Double
        if let t = given("temperature") {
            guard let n = t.finite, n >= 0, n <= 1 else { throw PaintEditorError("heat[\(i)]: temperature \(t.numberValue.map(jsText) ?? jsTemplate(t)) is out of range; use 0..1.") }
            temperature = n
        } else { temperature = DEFAULT_SURFACE_HEAT_TEMPERATURE }
        return HeatSource(x: x, y: y, radius: radius, temperature: temperature)
    }
}

/// The heat sources a surface's settings hold (none when it holds none or they don't read).
public func surfaceHeatSources(_ surface: PaintSurface?) -> [HeatSource] {
    guard let heat = surface?.rules["settings"]?.objectValue?["heat"] else { return [] }
    return (try? normalizeSurfaceHeat(heat)) ?? []
}

/// The built-in surface catalog, in tier order.
public let SURFACE_LIBRARY: [SurfacePreset] = PAPER_LIBRARY.map(groundedSurface) + FIELD_SURFACES + RULE_SURFACES + TIME_SURFACES

/// One group of the surface catalog: its `id`, display `label`, `tier` and the families it holds.
public struct SurfaceGroup: Equatable, Sendable {
    public var id: String
    public var label: String
    public var tier: Int
    public var families: [String]

    public var json: JSONObject {
        ["id": .string(id), "label": .string(label), "tier": .number(Double(tier)), "families": .array(families.map { .string($0) })]
    }
}

/// How a host groups the surface catalog, ordinary to strange, read from the paint UI contract
/// (`ui.json` `surfaceGroupings`). A group with no surfaces in the catalog yet is for families
/// still to come; hosts skip it.
public let SURFACE_GROUPINGS: [SurfaceGroup] = {
    guard let list = (try? PaintContracts.json("ui.json"))?.objectValue?["surfaceGroupings"]?.arrayValue else { return [] }
    return list.compactMap { v in
        guard let o = v.objectValue, let id = o["id"]?.stringValue, let label = o["label"]?.stringValue, let tier = o["tier"]?.numberValue else { return nil }
        return SurfaceGroup(id: id, label: label, tier: Int(tier), families: (o["families"]?.arrayValue ?? []).compactMap(\.stringValue))
    }
}()

/// A surface of the catalog by id, or nil.
public func surfacePreset(_ id: String) -> SurfacePreset? {
    SURFACE_LIBRARY.first { $0.id == id }
}

/// The surface a document has when none was chosen: its paper, as a grounded surface.
public func surfaceOfPaper(_ paper: PaperSettings) -> PaintSurface {
    PaintSurface(id: paper.preset, name: paper.name, family: "grounded", tier: 1)
}

private let UNSAFE_SURFACE_KEYS: Set<String> = ["__proto__", "constructor", "prototype"]

/// A saved or given surface with every field in range, or nil when it has no usable `id`.
public func normalizeSurface(_ raw: JSONValue?) -> PaintSurface? {
    guard let r = raw?.objectValue else { return nil }
    let id = r["id"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !id.isEmpty, id.utf16.count <= MAX_SURFACE_ID else { return nil }
    let known = surfacePreset(id)
    let family = r["family"]?.stringValue.flatMap { SURFACE_FAMILIES.contains($0) ? $0 : nil } ?? known?.family ?? "grounded"
    var tier = SURFACE_TIERS[family] ?? 1
    if case .number(let t)? = r["tier"], t.isFinite, t == t.rounded(), t >= 1, t <= Double(MAX_SURFACE_TIER) { tier = Int(t) }
    var name = known?.name ?? id
    if let n = r["name"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !n.isEmpty, n.utf16.count <= MAX_SURFACE_NAME { name = n }
    var rules = JSONObject()
    for (k, v) in r where !["id", "name", "family", "tier"].contains(k) && !UNSAFE_SURFACE_KEYS.contains(k) { rules[k] = v }
    return PaintSurface(id: id, name: name, family: family, tier: tier, rules: rules)
}

extension PaintEditorController {
    /// What the painting is on: the chosen surface, or its paper as a grounded surface.
    public func getSurface() -> (surface: PaintSurface, paper: PaperSettings) {
        (doc.surface ?? surfaceOfPaper(doc.paper), doc.paper)
    }

    /// `getSurface()` as the tools return it.
    public func surfaceJSON() -> JSONObject {
        let s = getSurface()
        return ["surface": .object(s.surface.json), "paper": .object(s.paper.json)]
    }

    /// Puts the painting on a surface of the catalog as one undo step (#960): its paper (keeping
    /// where the grain sits) with `paper` settings on top, and what the surface sets besides (UV
    /// light, ageing, symmetry, magnets, heat sources, a tilt bias, a current, a terrain), each overridden by the same field of `overrides`. A surface
    /// owns what it sets: anything the previous surface set and this one doesn't goes back to its
    /// default. Everything is checked before anything changes.
    @discardableResult
    public func setSurface(id: String, name: String? = nil, overrides: JSONObject = JSONObject()) throws -> (surface: PaintSurface, paper: PaperSettings) {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before changing the surface.") }
        guard let preset = surfacePreset(id) else { throw PaintEditorError("Unknown surface \"\(id)\". Call list_surfaces for the ids.") }
        var display = preset.name
        if let name {
            let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
            if n.isEmpty || n.utf16.count > MAX_SURFACE_NAME { throw PaintEditorError("Surface name must be 1..\(MAX_SURFACE_NAME) characters.") }
            display = n
        }
        guard let base = paperPreset(preset.paper) else { throw PaintEditorError("Surface \"\(preset.id)\" names paper \"\(preset.paper)\", which the paper library does not have.") }
        let own = preset.settings ?? JSONObject()
        func merged(_ key: String) -> JSONObject? {
            let a = own[key]?.objectValue, b = overrides[key]?.objectValue
            if a == nil && b == nil { return nil }
            var o = a ?? JSONObject()
            for (k, v) in b ?? JSONObject() { o[k] = v }
            return o
        }
        var settings = JSONObject()

        let paperFields = merged("paper") ?? JSONObject()
        for k in ["preset", "offset"] where paperFields.contains(k) {
            throw PaintEditorError("paper.\(k) can't be set on a surface; the surface's paper is \"\(base.preset)\" and the grain stays where it is.")
        }
        if let c = paperFields["color"] { _ = try parseColor(c, "paper color") }
        if let regions = paperFields["regions"] { try checkPaperRegions(regions) }
        if !paperFields.isEmpty { settings["paper"] = .object(paperFields) }
        var rawPaper = paperFields
        rawPaper["preset"] = .string(base.preset)
        if let o = doc.paper.offset { rawPaper["offset"] = pointJSON(Double(o.x), Double(o.y)) }
        let paper = normalizePaper(rawPaper, base)

        var newUv: UvLightSettings?
        if let uv = merged("uvLight") {
            if let on = uv["on"], on.boolValue == nil { throw PaintEditorError("on must be true or false.") }
            if let v = uv["strength"] { guard let s = v.finite, s >= 0, s <= 2 else { throw PaintEditorError("strength \(v.numberValue.map(jsText) ?? jsTemplate(v)) is out of range; use 0..2.") } }
            if let v = uv["ambient"] { guard let a = v.finite, a >= 0, a <= 1 else { throw PaintEditorError("ambient \(v.numberValue.map(jsText) ?? jsTemplate(v)) is out of range; use 0..1.") } }
            let n = normalizeUvLight(on: uv["on"]?.boolValue, strength: uv["strength"]?.numberValue, ambient: uv["ambient"]?.numberValue, DEFAULT_UV_LIGHT)
            newUv = n
            settings["uvLight"] = n.json
        }
        var newRoom: RoomLightSettings?
        if let room = merged("roomLight") {
            if let v = room["level"] { guard let l = v.finite, l >= 0, l <= 1 else { throw PaintEditorError("level \(v.numberValue.map(jsText) ?? jsTemplate(v)) is out of range; use 0 (dark) .. 1 (lit).") } }
            let n = normalizeRoomLight(level: room["level"]?.numberValue, DEFAULT_ROOM_LIGHT)
            newRoom = n
            settings["roomLight"] = n.json
        }
        var newAge: PaintAgeSettings?
        if let a = merged("age") {
            do { try validateAgeInput(a) } catch let e as PaintEditorError { throw PaintEditorError("age: \(e.message)") }
            let n = normalizeAge(a, DEFAULT_AGE)
            newAge = n
            settings["age"] = n.json
        }
        var newSymmetry: SymmetryGuide?
        if let sym = merged("symmetry") {
            let n = normalizeSymmetry(sym, defaultGuides(doc.canvas).symmetry)
            newSymmetry = n
            settings["symmetry"] = .object(n.json)
        }
        var magnetInput: [JSONObject]?
        if let list = overrides["magnets"]?.arrayValue {
            magnetInput = list.map { $0.objectValue ?? JSONObject() }
        } else if let list = own["magnets"]?.arrayValue {
            let w = Double(doc.canvas.width), h = Double(doc.canvas.height)
            magnetInput = list.compactMap(\.objectValue).map { m in
                var o: JSONObject = ["x": .number(JS.round((m["u"]?.numberValue ?? 0) * w)), "y": .number(JS.round((m["v"]?.numberValue ?? 0) * h))]
                if let s = m["strength"] { o["strength"] = s }
                if let r = m["radius"] { o["radius"] = r }
                return o
            }
        }
        var magnets: [PaintMagnet]?
        if let magnetInput {
            magnets = try magnetInput.enumerated().map { i, m in
                do {
                    return try normalizeMagnet(id: "mag\(i + 1)", x: m["x"]?.numberValue, y: m["y"]?.numberValue, strength: m["strength"]?.numberValue, radius: m["radius"]?.numberValue)
                } catch let e as PaintEditorError { throw PaintEditorError("magnets[\(i)]: \(e.message)") }
            }
            settings["magnets"] = .array(magnets!.map { m in ["x": .number(m.x), "y": .number(m.y), "strength": .number(m.strength), "radius": .number(m.radius)] })
        }

        var heatSources: [HeatSource]?
        if let list = overrides["heat"] {
            heatSources = try normalizeSurfaceHeat(list)
        } else if let list = own["heat"]?.arrayValue {
            let w = Double(doc.canvas.width), h = Double(doc.canvas.height)
            heatSources = try normalizeSurfaceHeat(.array(list.compactMap(\.objectValue).map { m in
                var o: JSONObject = ["x": .number(JS.round((m["u"]?.numberValue ?? 0) * w)), "y": .number(JS.round((m["v"]?.numberValue ?? 0) * h))]
                if let r = m["radius"] { o["radius"] = r }
                if let t = m["temperature"] { o["temperature"] = t }
                return .object(o)
            }))
        }
        var tiltBias: WetTilt?
        if let t = merged("tilt") {
            if let a = t["angle"] { guard let n = a.finite, n >= 0, n <= 90 else { throw PaintEditorError("tilt: angle \(a.numberValue.map(jsText) ?? jsTemplate(a)) is out of range; use 0 (flat) .. 90 (upright) degrees.") } }
            if let d = t["direction"] { guard d.finite != nil else { throw PaintEditorError("tilt: direction \(d.numberValue.map(jsText) ?? jsTemplate(d)) must be a finite number of degrees.") } }
            tiltBias = normalizeTilt(angle: t["angle"]?.numberValue, direction: t["direction"]?.numberValue)
        }
        if let heatSources {
            settings["heat"] = .array(heatSources.map { s in .object(["x": .number(s.x), "y": .number(s.y), "radius": .number(s.radius), "temperature": .number(s.temperature)]) })
        }
        if let tiltBias { settings["tilt"] = tiltBias.json }
        if let f = merged("flow") {
            func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
            if f.contains("center") { throw PaintEditorError("flow: a surface's current has no center; swirl and radial currents turn about the canvas centre. Use set_flow_map for a layer's own.") }
            guard let kind = f["kind"]?.stringValue, WET_FLOW_KINDS.contains(kind) else {
                let k = f["kind"]
                let text = k == nil ? "undefined" : k!.stringValue.map { "\"\($0)\"" } ?? shown(k!)
                throw PaintEditorError("flow: kind \(text) is not one of \(WET_FLOW_KINDS.joined(separator: ", ")).")
            }
            if let v = f["strength"] { guard let n = v.finite, n >= 0, n <= 1 else { throw PaintEditorError("flow: strength \(shown(v)) is out of range; use 0..1.") } }
            if let v = f["scale"] { guard let n = v.finite, n >= 8, n <= 1024 else { throw PaintEditorError("flow: scale \(shown(v)) is out of range; use 8..1024 px.") } }
            if let v = f["angle"] { guard v.finite != nil else { throw PaintEditorError("flow: angle \(shown(v)) must be a finite number of degrees.") } }
            if let v = f["seed"] { guard let n = v.finite, n == n.rounded(), n >= 0 else { throw PaintEditorError("flow: seed \(shown(v)) must be a whole number 0 or more.") } }
            if let v = f["clockwise"], v.boolValue == nil { throw PaintEditorError("flow: clockwise must be true or false.") }
            if kind != "none" { settings["flow"] = normalizeFlow(f).json }
        }
        if let t = merged("terrain") {
            func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
            guard let kind = t["kind"]?.stringValue, WET_TERRAIN_KINDS.contains(kind) else {
                let k = t["kind"]
                let text = k == nil ? "undefined" : k!.stringValue.map { "\"\($0)\"" } ?? shown(k!)
                throw PaintEditorError("terrain: kind \(text) is not one of \(WET_TERRAIN_KINDS.joined(separator: ", ")).")
            }
            _ = kind
            if let v = t["depth"] { guard let n = v.finite, n >= 0, n <= 1 else { throw PaintEditorError("terrain: depth \(shown(v)) is out of range; use 0..1.") } }
            if let v = t["scale"] { guard let n = v.finite, n >= 16, n <= 2048 else { throw PaintEditorError("terrain: scale \(shown(v)) is out of range; use 16..2048 px.") } }
            if let v = t["angle"] { guard v.finite != nil else { throw PaintEditorError("terrain: angle \(shown(v)) must be a finite number of degrees.") } }
            if let v = t["seed"] { guard let n = v.finite, n == n.rounded(), n >= 0 else { throw PaintEditorError("terrain: seed \(shown(v)) must be a whole number 0 or more.") } }
            settings["terrain"] = normalizeTerrain(t).json
        }
        if let m = merged("magnetism") {
            let v = m["strength"] ?? .number(0.5)
            guard let strength = v.finite, strength >= -1, strength <= 1 else {
                throw PaintEditorError("magnetism: strength \(v.numberValue.map(jsText) ?? jsTemplate(v)) is out of range; use -1..1.")
            }
            settings["magnetism"] = ["strength": .number(strength)]
        }
        if let k = merged("clock") {
            func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
            let r = k["rate"] ?? .number(1), d = k["drink"] ?? .number(0)
            guard let rate = r.finite, rate >= 0.25, rate <= 4 else { throw PaintEditorError("clock: rate \(shown(r)) is out of range; use 0.25..4.") }
            guard let drink = d.finite, drink >= 0, drink <= 1 else { throw PaintEditorError("clock: drink \(shown(d)) is out of range; use 0..1.") }
            settings["clock"] = ["rate": .number(rate), "drink": .number(drink)]
        }
        if let w = merged("water") {
            func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
            let vv = w["viscosity"] ?? .number(1), ev = w["evaporation"] ?? .number(1)
            guard let viscosity = vv.finite, viscosity >= 0, viscosity <= 1 else { throw PaintEditorError("water: viscosity \(shown(vv)) is out of range; use 0..1.") }
            guard let evaporation = ev.finite, evaporation >= 0, evaporation <= 1 else { throw PaintEditorError("water: evaporation \(shown(ev)) is out of range; use 0..1.") }
            settings["water"] = ["viscosity": .number(viscosity), "evaporation": .number(evaporation)]
        }
        if let m = merged("memory") {
            settings["memory"] = try normalizeGroundMemory(m).json
        }
        if let l = merged("life") {
            settings["life"] = try normalizeGroundLife(l).json
        }
        if let w = merged("warp") {
            settings["warp"] = try normalizeSurfaceWarp(w).json
        }
        if let m = merged("mirrors") {
            if m.contains("center") { throw PaintEditorError("mirrors: a surface's mirrors have no center; they turn about the canvas centre.") }
            guard let mode = m["mode"]?.stringValue, SYMMETRY_MODES.contains(mode) else {
                let k = m["mode"]
                let text = k == nil ? "undefined" : k!.stringValue.map { "\"\($0)\"" } ?? jsTemplate(k!)
                throw PaintEditorError("mirrors: mode \(text) is not one of \(SYMMETRY_MODES.joined(separator: ", ")).")
            }
            var mirrors = normalizeSymmetry(m, defaultGuides(doc.canvas).symmetry).json
            mirrors["center"] = nil
            if mode != "off" { settings["mirrors"] = .object(mirrors) }
        }
        if let dep = merged("deposit") {
            settings["deposit"] = try normalizeSurfaceDeposit(dep).json
        }

        // What the previous surface set and this one doesn't goes back to its default.
        let previous = doc.surface?.rules["settings"]?.objectValue ?? JSONObject()
        let uvLightNext = newUv ?? (previous.contains("uvLight") ? DEFAULT_UV_LIGHT : uvLight)
        let roomLightNext = newRoom ?? (previous.contains("roomLight") ? DEFAULT_ROOM_LIGHT : roomLight)
        let ageNext = newAge ?? (previous.contains("age") ? DEFAULT_AGE : age)
        let symmetryNext = newSymmetry ?? (previous.contains("symmetry") ? defaultGuides(doc.canvas).symmetry : guides.symmetry)
        if magnets == nil && previous.contains("magnets") { magnets = [] }

        var rules = JSONObject()
        if !settings.isEmpty { rules["settings"] = .object(settings) }
        let surface = PaintSurface(id: preset.id, name: display, family: preset.family, tier: preset.tier, rules: rules)
        var next = doc.with { $0.paper = paper; $0.surface = surface }
        // A ground that no longer remembers forgets what it held.
        if settings["memory"] == nil && next.groundMemory != nil { next = next.with { $0.groundMemory = nil } }
        // A ground no longer alive stops sowing; colonies it sowed stay, as cultures.
        if settings["life"] == nil && next.groundLife != nil { next = next.with { $0.groundLife = nil } }
        if settings["memory"] == nil && settings["life"] == nil && next.groundTimeAt != nil { next = next.with { $0.groundTimeAt = nil } }
        if let magnets {
            let ferro = advectDocumentFerro(next, magnets, steps: 4)
            next = withPaintEvent(next.with { d in
                d.magnets = magnets
                if d.ferro != nil { d.ferro = ferro }
            }, kind: "magnets", layerId: "", data: ["magnets": .array(magnets.map(\.json)), "advect": true])
            nextMagnetId = magnets.count + 1
        }
        // Heat sources warm the canvas now and hold it warm while time passes; heat the previous
        // surface held is left to cool.
        if let heatSources, !heatSources.isEmpty {
            let field = next.heat.map(cloneHeatField) ?? createHeatField(doc.canvas.width, doc.canvas.height)
            holdHeatSources(field, heatSources)
            if heatStats(field).max > 0 {
                next = next.with { $0.heat = field }
                _ = try dryWetFromHeat(field)
                next = withWetEvents(next)
            }
        }
        let uvBefore = uvLight
        let roomBefore = roomLight
        let guidesBefore = guides
        age = ageNext
        next = withAge(next)
        if wet.world != nil { beginWetOp() }
        commit("Surface", next)
        let entry = undoStack.last
        if uvLightNext != uvLight {
            uvLight = uvLightNext
            entry?.uvLight = (uvBefore, uvLight)
        }
        if roomLightNext != roomLight {
            roomLight = roomLightNext
            entry?.roomLight = (roomBefore, roomLight)
        }
        if symmetryNext != guides.symmetry {
            guides.symmetry = symmetryNext
            entry?.guides = (guidesBefore, guides)
        }
        wet.paperChanged()
        return getSurface()
    }

    /// Changes one number the current surface sets (#966), by path into its settings (a
    /// `sliders.surface` path such as `uvLight.strength` or `age.years`): the surface is set again
    /// with everything it applied and that one value changed, as one undo step.
    @discardableResult
    public func setSurfaceValue(_ path: String, _ value: Double) throws -> (surface: PaintSurface, paper: PaperSettings) {
        let settings = doc.surface?.rules["settings"]?.objectValue ?? JSONObject()
        let parts = path.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        let kind = parts.first ?? ""
        let rest = Array(parts.dropFirst())
        guard let surface = doc.surface, !kind.isEmpty, !rest.isEmpty, ["uvLight", "roomLight", "age", "symmetry", "paper", "tilt", "flow", "terrain", "magnetism", "clock", "water", "memory", "life", "warp", "mirrors", "deposit"].contains(kind), settings[kind] != nil,
              !rest.contains(where: { ["__proto__", "constructor", "prototype"].contains($0) }) else {
            throw PaintEditorError("The surface \(doc.surface.map { "\"\($0.id)\"" } ?? "(the paper alone)") doesn't set \"\(path)\"; use one of its surfaceSliders paths.")
        }
        guard value.isFinite else { throw PaintEditorError("\(path) must be a finite number.") }
        func patch(_ o: JSONObject, _ keys: ArraySlice<String>) -> JSONObject {
            var o = o
            guard let k = keys.first else { return o }
            if keys.count == 1 { o[k] = .number(value) } else { o[k] = .object(patch(o[k]?.objectValue ?? JSONObject(), keys.dropFirst())) }
            return o
        }
        var overrides = settings
        overrides[kind] = .object(patch(settings[kind]?.objectValue ?? JSONObject(), rest[...]))
        return try setSurface(id: surface.id, name: surface.name, overrides: overrides)
    }
}
