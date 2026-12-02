import Foundation
import PixerateCore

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

    public var json: JSONObject {
        ["id": .string(id), "name": .string(name), "family": .string(family), "tier": .number(Double(tier)), "paper": .string(paper), "description": .string(description)]
    }
}

private func groundedSurface(_ p: PaperSettings) -> SurfacePreset {
    SurfacePreset(id: p.preset, name: p.name, family: "grounded", tier: 1, paper: p.preset, description: "\(p.name): the paper on its own, with no fields or rules.")
}

/// The built-in surface catalog, in tier order.
public let SURFACE_LIBRARY: [SurfacePreset] = PAPER_LIBRARY.map(groundedSurface)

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

    /// Puts the painting on a surface of the catalog: its paper, keeping where the grain sits, and
    /// the surface itself, as one undo step. `name` renames it in this painting.
    @discardableResult
    public func setSurface(id: String, name: String? = nil) throws -> (surface: PaintSurface, paper: PaperSettings) {
        guard let preset = surfacePreset(id) else { throw PaintEditorError("Unknown surface \"\(id)\". Call list_surfaces for the ids.") }
        var display = preset.name
        if let name {
            let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
            if n.isEmpty || n.utf16.count > MAX_SURFACE_NAME { throw PaintEditorError("Surface name must be 1..\(MAX_SURFACE_NAME) characters.") }
            display = n
        }
        guard let base = paperPreset(preset.paper) else { throw PaintEditorError("Surface \"\(preset.id)\" names paper \"\(preset.paper)\", which the paper library does not have.") }
        var raw: JSONObject = ["preset": .string(base.preset)]
        if let o = doc.paper.offset { raw["offset"] = pointJSON(Double(o.x), Double(o.y)) }
        let paper = normalizePaper(raw, base)
        let surface = PaintSurface(id: preset.id, name: display, family: preset.family, tier: preset.tier)
        if wet.world != nil { beginWetOp() }
        commit("Surface", doc.with { $0.paper = paper; $0.surface = surface })
        wet.paperChanged()
        return getSurface()
    }
}
