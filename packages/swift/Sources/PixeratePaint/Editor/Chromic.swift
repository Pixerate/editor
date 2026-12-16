import Foundation
import PixerateCore
import PixerateRaster

/**
 * Photochromic and hydrochromic ink (`paint-editor/chromic.ts`): paint that shifts toward a second
 * colour under the UV light (photochromic) or where the paper is wet (hydrochromic), and back again.
 *
 * Both share one per-layer 4-channel surface in layer space, `doc.chroma[layerId]`:
 * `[R, G, B, code]` where RGB is the colour the ink turns and `code` says which trigger and at what
 * level (`chromaCode`): 0 no ink, 1..127 photochromic, 129..255 hydrochromic, the low 7 bits the
 * threshold. A twin of the stroke paints it, and at render time `ChromaCache` blends each inked pixel
 * from its paint colour toward the ink colour in a smooth band around the threshold.
 */

/// Which trigger a chromic ink answers.
public enum ChromaKind: String, Sendable {
    case photo
    case hydro
}

/// Half-width of the blend band around the threshold.
public let CHROMA_BAND = 0.12
/// The hydrochromic bit of a chroma code.
private let CHROMA_HYDRO = 128

public func emptyChroma() -> TiledSurface { emptySurface(4, 0) }

private func chromaFull4(_ t: Tile) -> [UInt8] {
    if t.data.count == TILE * TILE * 4 { return t.data }
    var out = [UInt8](repeating: 0, count: TILE * TILE * 4)
    let u = t.uniform ?? 0
    let b0 = UInt8((u >> 24) & 255)
    let b1 = UInt8((u >> 16) & 255)
    let b2 = UInt8((u >> 8) & 255)
    let b3 = UInt8(u & 255)
    var i = 0
    while i < out.count {
        out[i] = b0; out[i + 1] = b1; out[i + 2] = b2; out[i + 3] = b3
        i += 4
    }
    return out
}

/// The channel's code byte for an ink of `kind` with `threshold` (0.05..0.95).
public func chromaCode(_ kind: ChromaKind, _ threshold: Double) -> Int {
    let level = 1 + Int(JS.round(Swift.max(0, Swift.min(1, threshold)) * 126))
    return kind == .hydro ? CHROMA_HYDRO | level : level
}

/// The trigger and threshold a code byte stands for (nil for 0, no ink).
public func decodeChroma(_ code: Int) -> (kind: ChromaKind, threshold: Double)? {
    let level = code & 127
    if level == 0 { return nil }
    return (code & CHROMA_HYDRO != 0 ? .hydro : .photo, Double(level - 1) / 126)
}

/// The ink a brush lays in the chroma channel, or nil when it lays none.
public func brushChroma(_ brush: PaintBrush) -> (kind: ChromaKind, color: String, threshold: Double)? {
    if let p = brush.photochromic { return (.photo, p.uvColor, p.threshold) }
    if let h = brush.hydrochromic { return (.hydro, h.wetColor, h.threshold) }
    return nil
}

/**
 * Twin brush that writes or moves the chroma channel (`doc.chroma[id]`): with a chromic ink it lays
 * coverage where the stroke lays paint; erasers, smudges, blenders and pick-up brushes act on the
 * ink already there; other paint covers it (erases it).
 */
func chromaTwinBrush(_ brush: PaintBrush) -> PaintBrush {
    let active = brushChroma(brush) != nil
    var base = brush
    base.photochromic = nil
    base.hydrochromic = nil
    base.light = DEFAULT_LIGHT
    base.fluorescence = DEFAULT_FLUORESCENCE
    base.thermochromic = DEFAULT_THERMOCHROMIC
    base.paint = nil
    base.tip.blend = .normal
    if brush.engine == "eraser" || brush.engine == "smudge" || brush.engine == "blender" { return base }
    if brush.engine == "vortex" {
        var v = brushVortex(brush)
        if !active { v.ink = 0 }
        return normalizePaintBrush(["vortex": v.json], base)
    }
    let move = brush.engine == "impasto" ? (brush.impasto.tool == "knife" ? "smudge" : "dab") : brush.engine
    if active {
        var behavior = base.behavior.json.objectValue!
        behavior["pickup"] = 0
        return normalizePaintBrush(["engine": .string(move), "behavior": .object(behavior)], base)
    }
    if brush.engine == "mixer" || brush.behavior.pickup > 0 || (brush.engine == "impasto" && brush.impasto.tool == "knife") {
        return normalizePaintBrush(["engine": .string(move)], base)
    }
    var tip = base.tip.json.objectValue!
    tip["opacity"] = .number(brush.tip.opacity)
    return normalizePaintBrush(["engine": "eraser", "tip": .object(tip)], base)
}

/**
 * Encodes the ink into channel 3 after a twin stroke painted `rgb` with coverage in channel 3.
 * Existing ink blends its colour with the new ink by the twin's coverage; the code is the new ink's
 * where the coverage is at least half (codes are not levels: two inks never average into a third).
 */
func finalizeChromaStroke(_ twinOut: TiledSurface, _ before: TiledSurface, _ rgb: [Int], _ code: Int) -> TiledSurface {
    var out = before.tiles
    var keys = Array(before.tiles.keys)
    var seen = Set(keys)
    for k in twinOut.tiles.keys where seen.insert(k).inserted { keys.append(k) }
    let codeByte = UInt8(code)
    for key in keys {
        let afterTile = twinOut.tiles.get(key)
        let beforeTile = before.tiles.get(key)
        if let a = afterTile, let b = beforeTile, a === b { continue }
        // The twin paints on an empty channel: a tile it never reached is one this stroke left alone.
        guard let afterTile else { continue }
        let a = chromaFull4(afterTile)
        let b = beforeTile.map(chromaFull4)
        var dst = [UInt8](repeating: 0, count: TILE * TILE * 4)
        var i = 0
        while i < dst.count {
            defer { i += 4 }
            let cov = Double(a[i + 3]) / 255
            let prev = b?[i + 3] ?? 0
            if cov <= 0 && prev == 0 { continue }
            if prev == 0 {
                dst[i] = UInt8(rgb[0])
                dst[i + 1] = UInt8(rgb[1])
                dst[i + 2] = UInt8(rgb[2])
                dst[i + 3] = codeByte
            } else if cov <= 0 {
                dst[i] = b![i]
                dst[i + 1] = b![i + 1]
                dst[i + 2] = b![i + 2]
                dst[i + 3] = b![i + 3]
            } else {
                dst[i] = JS.u8c(JS.round(Double(b![i]) * (1 - cov) + Double(rgb[0]) * cov))
                dst[i + 1] = JS.u8c(JS.round(Double(b![i + 1]) * (1 - cov) + Double(rgb[1]) * cov))
                dst[i + 2] = JS.u8c(JS.round(Double(b![i + 2]) * (1 - cov) + Double(rgb[2]) * cov))
                dst[i + 3] = cov >= 0.5 ? codeByte : prev
            }
        }
        if let ft = finishTile(dst, 4, 0) { out.set(key, ft) } else { _ = out.delete(key) }
    }
    return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
}

/**
 * Settles the channel after a twin stroke that laid no ink (an eraser, a smudge, a blender, or paint
 * covering the ink): a pixel that had ink keeps its own code unless the stroke took away at least
 * half of it; a pixel the stroke smudged ink into keeps what arrived only at full strength.
 */
func settleChromaStroke(_ twinOut: TiledSurface, _ before: TiledSurface) -> TiledSurface {
    var out = twinOut.tiles
    for (key, afterTile) in twinOut.tiles {
        let beforeTile = before.tiles.get(key)
        if let b = beforeTile, b === afterTile { continue }
        let a = chromaFull4(afterTile)
        let b = beforeTile.map(chromaFull4)
        var dst = a
        var i = 0
        while i < dst.count {
            defer { i += 4 }
            let prev = b?[i + 3] ?? 0
            let now = a[i + 3]
            if now == prev { continue }
            let keep = prev != 0 ? Int(now) * 2 >= Int(prev) : now >= 192 && decodeChroma(Int(now)) != nil
            if keep {
                dst[i + 3] = prev != 0 ? prev : now
            } else {
                dst[i] = 0; dst[i + 1] = 0; dst[i + 2] = 0; dst[i + 3] = 0
            }
        }
        if let ft = finishTile(dst, 4, 0) { out.set(key, ft) } else { _ = out.delete(key) }
    }
    return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
}

/**
 * Merges two layers' chroma channels (document space) for merge down: the upper layer's ink where it
 * has some, else the lower layer's where the upper paint (`upperPaint`) leaves it showing (alpha
 * under half); codes are copied, never blended.
 */
func mergeChroma(_ below: TiledSurface?, _ above: TiledSurface?, _ upperPaint: TiledSurface?) -> TiledSurface? {
    if (below?.tiles.isEmpty ?? true) && (above?.tiles.isEmpty ?? true) { return nil }
    var keys: [TileKey] = []
    var seen = Set<TileKey>()
    for k in below?.tiles.keys ?? [] where seen.insert(k).inserted { keys.append(k) }
    for k in above?.tiles.keys ?? [] where seen.insert(k).inserted { keys.append(k) }
    var tiles = OrderedMap<TileKey, Tile>()
    for key in keys {
        let a = above?.tiles.get(key)
        guard let b = below?.tiles.get(key) else {
            if let a { tiles.set(key, a) }
            continue
        }
        let bd = chromaFull4(b)
        let ad = a.map(chromaFull4)
        let pd = upperPaint?.tiles.get(key).map(chromaFull4)
        var dst = [UInt8](repeating: 0, count: TILE * TILE * 4)
        var i = 0
        while i < dst.count {
            if let ad, ad[i + 3] != 0 {
                dst[i] = ad[i]; dst[i + 1] = ad[i + 1]; dst[i + 2] = ad[i + 2]; dst[i + 3] = ad[i + 3]
            } else if bd[i + 3] != 0 && (pd == nil || pd![i + 3] < 128) {
                dst[i] = bd[i]; dst[i + 1] = bd[i + 1]; dst[i + 2] = bd[i + 2]; dst[i + 3] = bd[i + 3]
            }
            i += 4
        }
        if let ft = finishTile(dst, 4, 0) { tiles.set(key, ft) }
    }
    return tiles.isEmpty ? nil : TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
}

/// What the chromic inks answer at render time.
public struct ChromaLight {
    /// The UV light reaching the canvas, 0..1 (the UV light's strength while it is on, else 0).
    public var uv: Double
    /// How wet each pixel of a document tile is (`PaintWetLayers.wetnessTile`), nil where dry.
    public var wetness: (Int, Int) -> [Float]?
    /// Changes whenever the wetness can have changed (the wet clock).
    public var wetRevision: Int

    public init(uv: Double, wetness: @escaping (Int, Int) -> [Float]?, wetRevision: Int) {
        self.uv = uv
        self.wetness = wetness
        self.wetRevision = wetRevision
    }
}

/// The UV level photochromic ink sees for a UV light setting.
public func chromaUv(_ uv: UvLightSettings) -> Double { uv.on ? Swift.min(1, uv.strength) : 0 }

private func chromaShift(_ level: Double, _ threshold: Double) -> Double {
    let u = Swift.min(1, Swift.max(0, (level - (threshold - CHROMA_BAND)) / (2 * CHROMA_BAND)))
    return u * u * (3 - 2 * u)
}

/// Tile cache for chromic colour shifting on one layer. Each entry holds the tiles it was made from
/// (`keep`), so their `ObjectIdentifier`s can't be reused by other tiles while the entry exists.
public final class ChromaCache {
    private var tiles: [TileKey: (cId: ObjectIdentifier, tId: ObjectIdentifier, ox: Int, oy: Int, uv: Double, rev: Int, tile: Tile, keep: (Tile, Tile))] = [:]

    public init() {}

    public func render(_ color: TiledSurface, _ chroma: TiledSurface?, _ offset: LayerOffset, _ light: ChromaLight) -> TiledSurface {
        guard let chroma, !chroma.tiles.isEmpty else { return color }
        var out = color.tiles
        var wetCache: [Int: [Float]?] = [:]
        func wetAt(_ dx: Int, _ dy: Int) -> Double {
            let tx = Int(JS.floor(Double(dx) / Double(TILE)))
            let ty = Int(JS.floor(Double(dy) / Double(TILE)))
            let k = (ty + 32768) * 65536 + (tx + 32768)
            let t: [Float]?
            if let cached = wetCache[k] { t = cached } else {
                t = light.wetness(tx, ty)
                wetCache[k] = .some(t)
            }
            guard let t else { return 0 }
            return Double(t[(dy - ty * TILE) * TILE + (dx - tx * TILE)])
        }
        for (key, cTile) in color.tiles {
            guard let tTile = chroma.tiles.get(key) else { continue }
            let cId = ObjectIdentifier(cTile)
            let tId = ObjectIdentifier(tTile)
            if let c = tiles[key], c.cId == cId, c.tId == tId, c.ox == offset.x, c.oy == offset.y, c.uv == light.uv, c.rev == light.wetRevision {
                out.set(key, c.tile)
                continue
            }
            let (tx, ty) = tileCoord(key)
            let cd = chromaFull4(cTile)
            let td = chromaFull4(tTile)
            var dst: [UInt8]? = nil
            for y in 0..<TILE {
                for x in 0..<TILE {
                    let i = (y * TILE + x) * 4
                    let code = Int(td[i + 3])
                    if code == 0 { continue }
                    guard let ink = decodeChroma(code) else { continue }
                    let level = ink.kind == .photo ? light.uv : wetAt(tx * TILE + x + offset.x, ty * TILE + y + offset.y)
                    if level <= 0 { continue }
                    let t = chromaShift(level, ink.threshold)
                    if t <= 0 { continue }
                    if dst == nil { dst = cd }
                    // Water thins the paint over hydrochromic ink, so that ink shows up to sixteen times
                    // the paint's own opacity; photochromic ink keeps the paint's.
                    let a = cd[i + 3]
                    if a == 0 { continue }
                    dst![i] = JS.u8c(JS.round(Double(cd[i]) * (1 - t) + Double(td[i]) * t))
                    dst![i + 1] = JS.u8c(JS.round(Double(cd[i + 1]) * (1 - t) + Double(td[i + 1]) * t))
                    dst![i + 2] = JS.u8c(JS.round(Double(cd[i + 2]) * (1 - t) + Double(td[i + 2]) * t))
                    if ink.kind == .hydro {
                        dst![i + 3] = JS.u8c(Swift.max(Double(a), JS.round(Swift.min(255, Double(a) * 16) * t)))
                    }
                }
            }
            let tile = dst.map { Tile(data: $0, uniform: nil) } ?? cTile
            tiles[key] = (cId, tId, offset.x, offset.y, light.uv, light.wetRevision, tile, (cTile, tTile))
            out.set(key, tile)
        }
        for k in Array(tiles.keys) where color.tiles.get(k) == nil || chroma.tiles.get(k) == nil { tiles[k] = nil }
        return TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
    }
}

/// The layer's chroma channel as saved under `ext.chroma` (`chromaToJSON`), or nil when empty.
func chromaToJSON(_ chroma: TiledSurface?) -> JSONValue? {
    guard let chroma, let b = chroma.bounds else { return nil }
    return ["rect": b.json, "chroma": .string(pngDataUrl(b.width, b.height, readRegion(chroma, b), 4))]
}

/// Saved form → chroma channel (`chromaFromJSON`); throws a sentence when it cannot be read.
func chromaFromJSON(_ raw: JSONValue) throws -> TiledSurface {
    guard let r = raw.objectValue, jsTruthy(r["rect"]), let url = r["chroma"]?.stringValue
    else { throw PaintEditorError("not a saved chromic ink channel") }
    guard let parsed = parseDataUrl(url) else { throw PaintEditorError("the chromic ink channel is not a PNG data URL") }
    let img = try decodePng(parsed.bytes)
    return try surfaceAtSavedRect(r["rect"], width: img.width, height: img.height, data: img.data, channels: 4)
}

extension PaintDocumentState {
    func settingChroma(_ layerId: String, _ next: TiledSurface?) {
        guard let next else { return }
        var out = chroma ?? OrderedMap()
        if !next.tiles.isEmpty { out.set(layerId, next) } else { _ = out.delete(layerId) }
        chroma = out
    }

    func removingChroma(_ ids: [String]) {
        guard var c = chroma, ids.contains(where: { c.has($0) }) else { return }
        for id in ids { _ = c.delete(id) }
        chroma = c
    }
}
