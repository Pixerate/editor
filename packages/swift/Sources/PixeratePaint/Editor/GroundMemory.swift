import Foundation
import PixerateCore
import PixerateRaster

/**
 * Ground memory (`paint-editor/ground-memory.ts`, #965): a surface that remembers paint taken off
 * it and brings it back as ground time passes. Whatever lowers a pixel layer's alpha leaves what it
 * took in the layer's memory, scaled by the surface's `show`; each step of ground time lays a share
 * of what is remembered back beneath the paint there now. 8-bit integer arithmetic on `JS.round`,
 * as in TS.
 */

/// A surface's memory settings (`settings.memory`).
public struct GroundMemorySettings: Equatable, Sendable {
    /// Ground hours for half of what is remembered to come back (0.05..1000, default 1).
    public var halfLife: Double
    /// How much of the paint taken off is remembered (0.05..1, default 1).
    public var show: Double
    /// Whether ground time also passes while the painting is closed (default false).
    public var whileClosed: Bool

    var json: JSONValue { ["halfLife": .number(halfLife), "show": .number(show), "whileClosed": .bool(whileClosed)] }

    init(halfLife: Double, show: Double, whileClosed: Bool) {
        self.halfLife = halfLife
        self.show = show
        self.whileClosed = whileClosed
    }

    /// Reads settings already checked by `normalizeGroundMemory` (as a surface stores them).
    init?(_ v: JSONValue?) {
        guard let o = v?.objectValue else { return nil }
        halfLife = o["halfLife"]?.numberValue ?? 1
        show = o["show"]?.numberValue ?? 1
        whileClosed = o["whileClosed"]?.boolValue ?? false
    }
}

/// The most ground time a reopened painting catches up in one step (a year of hours).
public let MAX_GROUND_CATCH_UP_HOURS: Double = 8760
/// The most hours one `advance_ground_time` call runs.
public let MAX_GROUND_ADVANCE_HOURS: Double = 1000

/// Commits that move or rebuild a layer's pixels rather than take paint off it.
let GROUND_MEMORY_SKIP_LABELS: Set<String> = [
    "Transform layer", "Move layer", "Canvas size", "Extend canvas", "New canvas",
    "Rasterize stroke layer", "Convert to stroke layer", "Rasterize effect layer", "Flatten relief",
]

/// Checks merged memory settings and fills the defaults (`normalizeGroundMemory`).
func normalizeGroundMemory(_ input: JSONObject) throws -> GroundMemorySettings {
    func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
    let h = input["halfLife"] ?? .number(1)
    let s = input["show"] ?? .number(1)
    let w = input["whileClosed"] ?? .bool(false)
    guard let halfLife = h.finite, halfLife >= 0.05, halfLife <= 1000 else {
        throw PaintEditorError("memory: halfLife \(shown(h)) is out of range; use 0.05..1000 ground hours.")
    }
    guard let show = s.finite, show >= 0.05, show <= 1 else {
        throw PaintEditorError("memory: show \(shown(s)) is out of range; use 0.05..1.")
    }
    guard let whileClosed = w.boolValue else { throw PaintEditorError("memory: whileClosed must be true or false.") }
    return GroundMemorySettings(halfLife: halfLife, show: show, whileClosed: whileClosed)
}

/// The share of what is remembered that `groundHours` of ground time brings back (0..1).
func healShare(_ groundHours: Double, _ halfLife: Double) -> Double {
    guard groundHours > 0 else { return 0 }
    return 1 - Foundation.pow(2, -groundHours / halfLife)
}

/// `memory` with what `after` took off `before` added (`rememberLoss`); `memory` itself when nothing was lost.
func rememberLoss(_ memory: TiledSurface?, _ before: TiledSurface, _ after: TiledSurface, _ show: Double) -> TiledSurface? {
    var tiles: OrderedMap<TileKey, Tile>? = nil
    for (key, bt) in before.tiles {
        let at = after.tiles.get(key)
        if at === bt { continue }
        let b = bt.data
        let a = at?.data
        var md: [UInt8]? = nil
        var i = 0
        while i < b.count {
            defer { i += 4 }
            let oa = Int(b[i + 3])
            let na = a.map { Int($0[i + 3]) } ?? 0
            if na >= oa { continue }
            let lost = Int(JS.round(Double(oa - na) * show))
            if lost <= 0 { continue }
            if md == nil {
                let mt = (tiles ?? memory?.tiles)?.get(key)
                md = mt?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4)
            }
            let ma = Int(md![i + 3])
            if ma == 0 {
                md![i] = b[i]
                md![i + 1] = b[i + 1]
                md![i + 2] = b[i + 2]
            } else {
                let sum = Double(ma + lost)
                for c in 0..<3 {
                    md![i + c] = UInt8(JS.round((Double(md![i + c]) * Double(ma) + Double(b[i + c]) * Double(lost)) / sum))
                }
            }
            md![i + 3] = UInt8(min(255, ma + lost))
        }
        guard let data = md else { continue }
        if tiles == nil { tiles = memory?.tiles ?? OrderedMap() }
        if let t = finishTile(data, 4, 0) { tiles!.set(key, t) } else { _ = tiles!.delete(key) }
    }
    guard let tiles else { return memory }
    return TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
}

/// What one heal step did to a layer.
struct HealResult {
    var surface: TiledSurface
    /// What is still remembered, or `nil` when all of it came back.
    var memory: TiledSurface?
    /// Pixels whose paint changed.
    var restored: Int
}

/// Lays `share` of what `memory` holds back under `surface`'s paint (`healLayer`).
func healLayer(_ surface: TiledSurface, _ memory: TiledSurface, _ share: Double) -> HealResult {
    guard share > 0 else { return HealResult(surface: surface, memory: memory, restored: 0) }
    var layerTiles = surface.tiles
    var memoryTiles = memory.tiles
    var restored = 0
    var changed = false
    for (key, mt) in memory.tiles {
        let m = mt.data
        let lt = surface.tiles.get(key)
        var ld: [UInt8]? = nil
        var nm: [UInt8]? = nil
        var i = 0
        while i < m.count {
            defer { i += 4 }
            let ma = Int(m[i + 3])
            if ma == 0 { continue }
            let d = Int(JS.round(Double(ma) * share))
            if d <= 0 { continue }
            if nm == nil { nm = m }
            if ld == nil { ld = lt?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4) }
            let left = ma - d
            nm![i + 3] = UInt8(left)
            if left == 0 {
                nm![i] = 0
                nm![i + 1] = 0
                nm![i + 2] = 0
            }
            let ca = Int(ld![i + 3])
            if ca == 255 { continue }
            // The remembered paint fills the gap the pixel's own paint leaves, beneath it.
            let w = min(d, 255 - ca)
            let a = ca + w
            var rgb = [UInt8](repeating: 0, count: 3)
            for c in 0..<3 {
                rgb[c] = UInt8(JS.round((Double(ld![i + c]) * Double(ca) + Double(m[i + c]) * Double(w)) / Double(a)))
            }
            if rgb[0] != ld![i] || rgb[1] != ld![i + 1] || rgb[2] != ld![i + 2] || a != ca {
                ld![i] = rgb[0]
                ld![i + 1] = rgb[1]
                ld![i + 2] = rgb[2]
                ld![i + 3] = UInt8(a)
                restored += 1
            }
        }
        if let nm {
            changed = true
            if let t = finishTile(nm, 4, 0) { memoryTiles.set(key, t) } else { _ = memoryTiles.delete(key) }
        }
        if let ld {
            if let t = finishTile(ld, 4, 0) { layerTiles.set(key, t) } else { _ = layerTiles.delete(key) }
        }
    }
    guard changed else { return HealResult(surface: surface, memory: memory, restored: 0) }
    return HealResult(
        surface: restored > 0 ? TiledSurface(channels: 4, tiles: layerTiles, defaultValue: 0) : surface,
        memory: memoryTiles.isEmpty ? nil : TiledSurface(channels: 4, tiles: memoryTiles, defaultValue: 0),
        restored: restored
    )
}

/// How much a layer remembers: pixels holding remembered paint and their bounds (layer pixels).
func groundMemoryInfo(_ memory: TiledSurface?) -> (pixels: Int, bounds: RasterRect?) {
    guard let memory else { return (0, nil) }
    var pixels = 0
    for t in memory.tiles.values {
        var i = 3
        while i < t.data.count {
            if t.data[i] > 0 { pixels += 1 }
            i += 4
        }
    }
    return (pixels, pixels > 0 ? contentBounds(memory) : nil)
}

func groundMemoryToJSON(_ memory: TiledSurface) -> JSONValue? {
    guard let b = contentBounds(memory) else { return nil }
    return ["rect": b.json, "pixels": .string(pngDataUrl(b.width, b.height, readRegion(memory, b), 4))]
}

/// Saved form → memory; throws a sentence when it cannot be read.
func groundMemoryFromJSON(_ raw: JSONValue) throws -> TiledSurface {
    guard let r = raw.objectValue, jsTruthy(r["rect"]), let url = r["pixels"]?.stringValue
    else { throw PaintEditorError("not a saved ground memory") }
    guard let parsed = parseDataUrl(url) else { throw PaintEditorError("the memory is not a PNG data URL") }
    let img = try decodePng(parsed.bytes)
    return try surfaceAtSavedRect(r["rect"], width: img.width, height: img.height, data: img.data, channels: 4)
}

extension PaintEditorController {
    /// The surface's memory settings (#965), when the ground remembers.
    public func groundMemorySettings(_ d: PaintDocumentState? = nil) -> GroundMemorySettings? {
        GroundMemorySettings((d ?? doc).surface?.rules["settings"]?.objectValue?["memory"])
    }

    /// Whether the ground's memory acts on `l`: a pixel layer drawn by hand, not from strokes, an effect or wet paint.
    func groundRemembers(_ d: PaintDocumentState, _ l: RasterLayer, _ wetIds: Set<String>) -> Bool {
        l.isPixel && d.liveStrokes?.get(l.id) == nil && d.effectLayers?.get(l.id) == nil && !wetIds.contains(l.id)
    }

    /// `next` with what this change took off each pixel layer remembered by the ground (`withGroundMemory`).
    func withGroundMemory(_ label: String, _ next: PaintDocumentState, base: PaintDocumentState) -> PaintDocumentState {
        let sameLayers = next.layers.count == base.layers.count && zip(next.layers, base.layers).allSatisfy { $0 === $1 }
        guard let settings = groundMemorySettings(next), !sameLayers, !GROUND_MEMORY_SKIP_LABELS.contains(label) else { return next }
        let wetIds = Set(wet.wetLayerIds())
        var memory = next.groundMemory
        var changed = false
        for l in flattenLayers(next.layers) where groundRemembers(next, l, wetIds) {
            guard let old = findLayer(base.layers, l.id)?.layer, old.isPixel, let after = l.surface else { continue }
            let before = old.pixelSurface
            if before === after || old.pixelOffset != l.pixelOffset { continue }
            let had = memory?.get(l.id)
            if let m = rememberLoss(had, before, after, settings.show), m !== had {
                var g = memory ?? OrderedMap()
                g.set(l.id, m)
                memory = g
                changed = true
            }
        }
        return changed ? next.with { $0.groundMemory = memory } : next
    }

    /// How fast ground time runs: the surface clock's rate (1 without one).
    func groundRate() -> Double {
        doc.surface?.rules["settings"]?.objectValue?["clock"]?.objectValue?["rate"]?.numberValue ?? 1
    }

    /// What the ground remembers (`getGroundMemory`).
    public func getGroundMemory(now: Double = Date().timeIntervalSince1970 * 1000) -> JSONObject {
        let settings = groundMemorySettings()
        var layers: [JSONValue] = []
        for l in flattenLayers(doc.layers) where l.isPixel {
            let info = groundMemoryInfo(doc.groundMemory?.get(l.id))
            if info.pixels == 0 { continue }
            let o = l.pixelOffset
            let bounds: JSONValue = info.bounds.map { RasterRect(x: $0.x + o.x, y: $0.y + o.y, width: $0.width, height: $0.height).json } ?? .null
            layers.append(["layerId": .string(l.id), "pixels": .number(Double(info.pixels)), "bounds": bounds])
        }
        let pending = groundPendingHours(now)
        return [
            "remembers": .bool(settings != nil),
            "memory": settings?.json ?? .null,
            "rate": .number(groundRate()),
            "layers": .array(layers),
            "pendingHours": .number(pending),
        ]
    }

    /// Lets `hours` of time pass on a ground that remembers, as one undo step (`advanceGroundTime`).
    @discardableResult
    public func advanceGroundTime(_ hours: Double) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before letting ground time pass.") }
        let memory = groundMemorySettings()
        let life = groundLifeSettings()
        if memory == nil && life == nil {
            let named = doc.surface.map { "\"\($0.id)\"" } ?? "(the paper alone)"
            throw PaintEditorError("The surface \(named) neither remembers paint nor lives; choose one that does (healing-gesso, palimpsest-vellum, mould-linen) or set_surface with memory or life first.")
        }
        guard hours.isFinite, hours > 0, hours <= MAX_GROUND_ADVANCE_HOURS else {
            throw PaintEditorError("hours \(jsText(hours)) is out of range; use more than 0 and up to \(jsText(MAX_GROUND_ADVANCE_HOURS)).")
        }
        return runGroundTime(memory, life, hours, "Ground time")
    }

    /// Catches up the ground time a `whileClosed` painting missed while closed (`catchUpGroundTime`); `nil` with none.
    @discardableResult
    public func catchUpGroundTime(now: Double = Date().timeIntervalSince1970 * 1000) throws -> JSONObject? {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before catching up ground time.") }
        let memory = groundMemorySettings()
        let life = groundLifeSettings()
        let hours = groundPendingHours(now)
        guard hours > 0 else { return nil }
        // Only what keeps going while the painting is closed catches up.
        return runGroundTime(memory?.whileClosed == true ? memory : nil, life?.whileClosed == true ? life : nil, hours, "Ground time while closed", at: JS.round(now))
    }

    private func runGroundTime(_ memory: GroundMemorySettings?, _ life: GroundLifeSettings?, _ hours: Double, _ label: String, at: Double? = nil) -> JSONObject {
        flushCulturePreview()
        let groundHours = hours * groundRate()
        let share = memory.map { healShare(groundHours, $0.halfLife) } ?? 0
        let wetIds = Set(wet.wetLayerIds())
        var next = doc
        var layers: [JSONValue] = []
        var restored = 0
        for l in memory != nil ? flattenLayers(doc.layers) : [] {
            guard let memory = doc.groundMemory?.get(l.id), groundRemembers(doc, l, wetIds), !isLayerLocked(l.locks, .pixels) else { continue }
            let r = healLayer(l.pixelSurface, memory, share)
            if r.memory === memory { continue }
            let cur = next
            if r.surface !== l.pixelSurface {
                next = cur.with { $0.layers = mapLayer(cur.layers, l.id) { x in x.withSurface(r.surface) } }
            }
            var g = next.groundMemory ?? OrderedMap()
            if let m = r.memory { g.set(l.id, m) } else { _ = g.delete(l.id) }
            next = next.with { $0.groundMemory = g.isEmpty ? nil : g }
            restored += r.restored
            layers.append(["layerId": .string(l.id), "restored": .number(Double(r.restored)), "remembered": .number(Double(groundMemoryInfo(r.memory).pixels))])
        }
        var lifeResult: JSONValue = .null
        if let life {
            let lived = runGroundLife(next, life, groundHours)
            next = lived.doc
            lifeResult = lived.result
        }
        if let at { next = next.with { $0.groundTimeAt = at } }
        if next !== doc { commit(label, next) }
        return [
            "hours": .number(JS.round(hours * 1e6) / 1e6),
            "groundHours": .number(JS.round(groundHours * 1e6) / 1e6),
            "share": .number(JS.round(share * 1e6) / 1e6),
            "restored": .number(Double(restored)),
            "layers": .array(layers),
            "life": lifeResult,
        ]
    }

    /// Forgets what the ground remembers of one layer, or of every layer, as one undo step (`forgetGroundMemory`).
    @discardableResult
    public func forgetGroundMemory(_ layerId: String? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before forgetting ground memory.") }
        if let layerId {
            guard let l = findLayer(doc.layers, layerId)?.layer else { throw PaintEditorError("Layer \"\(layerId)\" not found; use a pixel layer id from list_layers.") }
            if !l.isPixel { throw PaintEditorError("Layer \"\(layerId)\" is not a pixel layer; the ground only remembers pixel layers.") }
        }
        let ids = (doc.groundMemory?.keys ?? []).filter { layerId == nil || $0 == layerId }
        var forgotten = 0
        var layers: [JSONValue] = []
        var g = doc.groundMemory ?? OrderedMap()
        for id in ids {
            let n = groundMemoryInfo(g.get(id)).pixels
            _ = g.delete(id)
            if n == 0 { continue }
            forgotten += n
            layers.append(.string(id))
        }
        if !ids.isEmpty {
            let kept = g
            commit("Forget ground memory", doc.with { $0.groundMemory = kept.isEmpty ? nil : kept })
        }
        return ["forgotten": .number(Double(forgotten)), "layers": .array(layers)]
    }

    /// The saved ground memory and time (`groundMemory`, `groundTimeAt` extensions).
    func groundMemoryJSON(_ d: PaintDocumentState) -> JSONObject {
        var out = JSONObject()
        var memory = JSONObject()
        for (id, m) in d.groundMemory ?? OrderedMap() where findLayer(d.layers, id)?.layer.isPixel == true {
            if let saved = groundMemoryToJSON(m) { memory[id] = saved }
        }
        if !memory.isEmpty { out["groundMemory"] = .object(memory) }
        if let at = d.groundTimeAt, at.isFinite { out["groundTimeAt"] = .number(at) }
        if let g = d.groundLife { out["groundLife"] = ["sown": .number(Double(g.sown)), "carry": .number(Double(g.carry))] }
        return out
    }
}

/// The handlers of the ground memory tools (`tools.ts`, #965).
func paintGroundMemoryHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["get_ground_memory"] = { _ in .object(c.getGroundMemory()) }
    h["get_ground_life"] = { _ in .object(c.getGroundLife()) }
    h["advance_ground_time"] = { a in .object(try c.advanceGroundTime(try AdvanceGroundTimeArguments(a).hours)) }
    h["catch_up_ground_time"] = { _ in try c.catchUpGroundTime().map { .object($0) } ?? .null }
    h["forget_ground_memory"] = { a in .object(try c.forgetGroundMemory(try ForgetGroundMemoryArguments(a).layerId)) }
    return h
}
