import Foundation
import PixerateCore
import PixerateRaster

/**
 * Smart inks (`paint-editor/heat.ts`): UV-fluorescent ink (`doc.fluor[layerId]` + `uvLight`) and
 * thermochromic ink (`doc.thermo[layerId]` + `doc.heat`).
 */

/// View / document UV blacklight setting.
public struct UvLightSettings: Equatable, Sendable {
    public var on: Bool = false
    public var strength: Double = 1
    public var ambient: Double = 0.15

    public init(on: Bool = false, strength: Double = 1, ambient: Double = 0.15) {
        self.on = on
        self.strength = strength
        self.ambient = ambient
    }

    public var json: JSONValue {
        ["on": .bool(on), "strength": .number(strength), "ambient": .number(ambient)]
    }
}

public let DEFAULT_UV_LIGHT = UvLightSettings(on: false, strength: 1, ambient: 0.15)

public func normalizeUvLight(on: Bool? = nil, strength: Double? = nil, ambient: Double? = nil, _ base: UvLightSettings = DEFAULT_UV_LIGHT) -> UvLightSettings {
    func num(_ v: Double?, _ d: Double) -> Double { v.flatMap { $0.isFinite ? $0 : nil } ?? d }
    return UvLightSettings(
        on: on ?? base.on,
        strength: Swift.min(2, Swift.max(0, num(strength, base.strength))),
        ambient: Swift.min(1, Swift.max(0, num(ambient, base.ambient)))
    )
}

/// The paper dimmed to `uv.ambient` while the UV blacklight is on.
public func uvPaper(_ paper: PaperSettings, _ uv: UvLightSettings) -> PaperSettings {
    if !uv.on || uv.ambient >= 1 { return paper }
    let rgb = hexToRgb8(paper.color)
    func toHex(_ v: Int) -> String { String(Int(JS.round(Swift.min(255, Swift.max(0, Double(v) * uv.ambient)))), radix: 16).leftPad(2) }
    var next = paper
    next.color = "#\(toHex(rgb[0]))\(toHex(rgb[1]))\(toHex(rgb[2]))"
    return next
}

public func emptyFluor() -> TiledSurface { emptySurface(4, 0) }
public func emptyThermo() -> TiledSurface { emptySurface(4, 0) }

private func expand4(_ t: Tile) -> [UInt8] {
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

/// Twin brush that writes or moves the per-layer 4-channel fluorescence surface (`doc.fluor[id]`).
func fluorTwinBrush(_ brush: PaintBrush) -> PaintBrush {
    let f = brush.fluorescence.amount
    var base = brush
    base.light = DEFAULT_LIGHT
    base.fluorescence = DEFAULT_FLUORESCENCE
    base.thermochromic = DEFAULT_THERMOCHROMIC
    base.tip.blend = .normal
    if brush.engine == "eraser" || brush.engine == "smudge" || brush.engine == "blender" { return base }
    if brush.engine == "vortex" {
        // A vortex swirls the fluorescent ink already there, and adds its own only when it carries some.
        var v = brushVortex(brush)
        if !(f > 0) { v.ink = 0 }
        var tip = base.tip.json.objectValue!
        tip["opacity"] = .number(f > 0 ? brush.tip.opacity * f : brush.tip.opacity)
        tip["blend"] = "normal"
        return normalizePaintBrush(["tip": .object(tip), "vortex": v.json], base)
    }
    let move = brush.engine == "impasto" ? (brush.impasto.tool == "knife" ? "smudge" : "dab") : brush.engine
    if f > 0 {
        var tip = base.tip.json.objectValue!
        tip["opacity"] = .number(brush.tip.opacity * f)
        tip["blend"] = "normal"
        return normalizePaintBrush(["engine": .string(move), "tip": .object(tip)], base)
    }
    if brush.engine == "mixer" || brush.behavior.pickup > 0 || (brush.engine == "impasto" && brush.impasto.tool == "knife") {
        return normalizePaintBrush(["engine": .string(move)], base)
    }
    var tip = base.tip.json.objectValue!
    tip["opacity"] = .number(brush.tip.opacity)
    return normalizePaintBrush(["engine": "eraser", "tip": .object(tip), "paint": .null], base)
}

/// Twin brush that writes or moves the per-layer 4-channel thermochromic surface (`doc.thermo[id]`).
func thermoTwinBrush(_ brush: PaintBrush) -> PaintBrush {
    let active = brush.thermochromic.hotColor != nil
    var base = brush
    base.light = DEFAULT_LIGHT
    base.fluorescence = DEFAULT_FLUORESCENCE
    base.thermochromic = DEFAULT_THERMOCHROMIC
    base.paint = nil
    base.tip.blend = .normal
    if brush.engine == "eraser" || brush.engine == "smudge" || brush.engine == "blender" { return base }
    if brush.engine == "vortex" {
        // A vortex swirls the thermochromic ink already there, and adds its own only when it carries some.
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

/// Encodes `threshold` (`0.05..0.95`) into channel 3 (`1..255`) of a thermochromic surface after a twin stroke.
func finalizeThermoStroke(_ twinOut: TiledSurface, _ before: TiledSurface, _ hotRgb: [Int], _ threshold: Double) -> TiledSurface {
    let thByte = UInt8(Swift.max(1, Swift.min(255, Int(JS.round(threshold * 255)))))
    var out = before.tiles
    var keys = before.tiles.keys
    for k in twinOut.tiles.keys where !keys.contains(k) { keys.append(k) }
    for key in keys {
        let afterTile = twinOut.tiles.get(key)
        let beforeTile = before.tiles.get(key)
        if let a = afterTile, let b = beforeTile, a === b { continue }
        // The twin paints on an empty channel: a tile it never reached is one this stroke left alone.
        guard let afterTile else { continue }
        let aData = expand4(afterTile)
        let bData = beforeTile.map(expand4)
        var dst = [UInt8](repeating: 0, count: TILE * TILE * 4)
        var i = 0
        while i < dst.count {
            defer { i += 4 }
            let cov = Double(aData[i + 3]) / 255
            let prevTh = bData?[i + 3] ?? 0
            if cov <= 0 && prevTh == 0 { continue }
            if prevTh == 0 {
                dst[i] = UInt8(hotRgb[0])
                dst[i + 1] = UInt8(hotRgb[1])
                dst[i + 2] = UInt8(hotRgb[2])
                dst[i + 3] = thByte
            } else if cov <= 0, let bData {
                dst[i] = bData[i]
                dst[i + 1] = bData[i + 1]
                dst[i + 2] = bData[i + 2]
                dst[i + 3] = prevTh
            } else if let bData {
                dst[i] = JS.u8c(JS.round(Double(bData[i]) * (1 - cov) + Double(hotRgb[0]) * cov))
                dst[i + 1] = JS.u8c(JS.round(Double(bData[i + 1]) * (1 - cov) + Double(hotRgb[1]) * cov))
                dst[i + 2] = JS.u8c(JS.round(Double(bData[i + 2]) * (1 - cov) + Double(hotRgb[2]) * cov))
                dst[i + 3] = UInt8(Swift.max(1, Int(JS.round(Double(prevTh) * (1 - cov) + Double(thByte) * cov))))
            }
        }
        if let ft = finishTile(dst, 4, 0) { out.set(key, ft) } else { _ = out.delete(key) }
    }
    return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
}

/// Scales the alpha channel of a 4-channel RGBA surface (`fluor`) by `k` (0..1).
func scaleFluor(_ surface: TiledSurface, _ k: Double) -> TiledSurface {
    if k <= 0 || surface.tiles.isEmpty { return emptyFluor() }
    if k >= 1 { return TiledSurface(channels: 4, tiles: surface.tiles, defaultValue: 0) }
    var tiles = OrderedMap<TileKey, Tile>()
    for (key, tile) in surface.tiles {
        var dst = expand4(tile)
        var i = 3
        while i < dst.count {
            dst[i] = JS.u8c(JS.round(Double(dst[i]) * k))
            i += 4
        }
        if let ft = finishTile(dst, 4, 0) { tiles.set(key, ft) }
    }
    return TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
}

/// Merges two 4-channel surfaces (`above` over `below`) when merging layers down.
func mergeFourChannel(_ below: TiledSurface?, _ above: TiledSurface?) -> TiledSurface? {
    let bEmpty = below?.tiles.isEmpty ?? true
    let aEmpty = above?.tiles.isEmpty ?? true
    if bEmpty && aEmpty { return nil }
    if bEmpty { return TiledSurface(channels: 4, tiles: above!.tiles, defaultValue: 0) }
    if aEmpty { return TiledSurface(channels: 4, tiles: below!.tiles, defaultValue: 0) }
    var keys = below!.tiles.keys
    for k in above!.tiles.keys where !keys.contains(k) { keys.append(k) }
    var tiles = OrderedMap<TileKey, Tile>()
    for key in keys {
        let b = below!.tiles.get(key)
        let a = above!.tiles.get(key)
        guard let a else {
            if let b { tiles.set(key, b) }
            continue
        }
        guard let b else {
            tiles.set(key, a)
            continue
        }
        let bd = expand4(b)
        let ad = expand4(a)
        var dst = [UInt8](repeating: 0, count: TILE * TILE * 4)
        var i = 0
        while i < dst.count {
            defer { i += 4 }
            let sa = Double(ad[i + 3]) / 255
            let da = Double(bd[i + 3]) / 255
            let oa = sa + da * (1 - sa)
            if oa <= 0 { continue }
            for c in 0..<3 {
                dst[i + c] = JS.u8c(JS.round((Double(ad[i + c]) * sa + Double(bd[i + c]) * da * (1 - sa)) / oa))
            }
            dst[i + 3] = JS.u8c(JS.round(oa * 255))
        }
        if let ft = finishTile(dst, 4, 0) { tiles.set(key, ft) }
    }
    return tiles.isEmpty ? nil : TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
}

private func fluorIntensitySurface(_ fluor: TiledSurface) -> TiledSurface {
    var tiles = OrderedMap<TileKey, Tile>()
    for (key, tile) in fluor.tiles {
        let src = expand4(tile)
        var dst = [UInt8](repeating: 0, count: TILE * TILE)
        for p in 0..<(TILE * TILE) { dst[p] = src[p * 4 + 3] }
        if let ft = finishTile(dst, 1, 0) { tiles.set(key, ft) }
    }
    return TiledSurface(channels: 1, tiles: tiles, defaultValue: 0)
}

public func computeUvSpill(_ fluor: TiledSurface, _ strength: Double) -> TiledSurface? {
    if fluor.tiles.isEmpty || strength <= 0 { return nil }
    let intensity = fluorIntensitySurface(fluor)
    if intensity.tiles.isEmpty { return nil }
    return computeSpill(fluor, intensity, LightSpill(radius: 20, strength: Swift.min(2, 0.9 * strength)))
}

/// What `UvCache.render` draws besides daylight paint and fluorescent ink: glow-in-the-dark phosphor
/// (`doc.phosphor[id]`, `[R, G, B, amount]`) emitting at `gain` (`glowGain`), and the layer's light
/// paint (`doc.light[id]`), which keeps its own brightness as the room dims.
public struct UvGlowInput {
    public var phosphor: TiledSurface?
    public var gain: Double
    public var light: TiledSurface?

    public init(phosphor: TiledSurface?, gain: Double, light: TiledSurface?) {
        self.phosphor = phosphor
        self.gain = gain
        self.light = light
    }
}

/// A 1-channel tile at full size.
private func expand1(_ t: Tile) -> [UInt8] {
    if t.data.count == TILE * TILE { return t.data }
    return [UInt8](repeating: UInt8((t.uniform ?? 0) & 255), count: TILE * TILE)
}

/// Tile cache for UV blacklight rendering on one layer. Entries hold the tiles and surfaces they
/// were keyed on (`keep`, `src`), so their `ObjectIdentifier`s can't be reused while cached.
public final class UvCache {
    private struct Inputs: Equatable {
        var cId: ObjectIdentifier?
        var fId: ObjectIdentifier?
        var uv: UvLightSettings
        var pId: ObjectIdentifier?
        var pg: Double
        var lId: ObjectIdentifier?
    }

    private var tiles: [TileKey: (inputs: Inputs, tile: Tile, keep: [Tile])] = [:]
    private var spillCache: (fluorId: ObjectIdentifier, strength: Double, surface: TiledSurface?, src: TiledSurface)?
    private var glowSpillCache: (phosphorId: ObjectIdentifier, gain: Double, surface: TiledSurface?, src: TiledSurface)?

    public init() {}

    /// The layer under `uv` (`sceneUv`); `glow` adds phosphor and light paint (pixel-identical without it).
    public func render(_ color: TiledSurface, _ fluor: TiledSurface?, _ uv: UvLightSettings, glow: UvGlowInput? = nil) -> TiledSurface {
        if !uv.on { return color }
        let phosphor = glow?.phosphor != nil && glow!.gain > 0 ? glow!.phosphor : nil
        let pg = phosphor != nil ? glow!.gain : 0
        let light = glow?.light != nil && uv.ambient < 1 ? glow!.light : nil
        var keys = color.tiles.keys
        var keySet = Set(keys)
        for extra in [fluor, phosphor] {
            guard let extra else { continue }
            for k in extra.tiles.keys where keySet.insert(k).inserted { keys.append(k) }
        }
        var out = OrderedMap<TileKey, Tile>()
        for key in keys {
            let cTile = color.tiles.get(key)
            let fTile = fluor?.tiles.get(key)
            let pTile = phosphor?.tiles.get(key)
            let lTile = light?.tiles.get(key)
            if cTile == nil && (fTile == nil || uv.strength <= 0) && pTile == nil { continue }
            let inputs = Inputs(cId: cTile.map(ObjectIdentifier.init), fId: fTile.map(ObjectIdentifier.init), uv: uv, pId: pTile.map(ObjectIdentifier.init), pg: pg, lId: lTile.map(ObjectIdentifier.init))
            if let cached = tiles[key], cached.inputs == inputs {
                out.set(key, cached.tile)
                continue
            }
            let cd = cTile.map(expand4)
            let fd = (fTile != nil && uv.strength > 0) ? expand4(fTile!) : nil
            let pd = pTile.map(expand4)
            let ld = lTile.map(expand1)
            var dst = [UInt8](repeating: 0, count: TILE * TILE * 4)
            let amb = uv.ambient
            let str = uv.strength
            var i = 0
            while i < dst.count {
                defer { i += 4 }
                let ca = cd?[i + 3] ?? 0
                let fa = fd?[i + 3] ?? 0
                let pa = pd?[i + 3] ?? 0
                if ca == 0 && fa == 0 && pa == 0 { continue }
                let fGain = (Double(fa) / 255) * str
                let fCov = Swift.min(1, fGain)
                let pGain = (Double(pa) / 255) * pg
                let pCov = Swift.min(1, pGain)
                // Light paint gives its own light: it keeps its brightness as the room dims.
                let lit = ld.map { Swift.min(1, (Double($0[i >> 2]) / 255) * 1.5) } ?? 0
                let a = amb + (1 - amb) * lit
                let cov = Swift.max(fCov, pCov)
                for c in 0..<3 {
                    let baseLin = ca > 0 ? SRGB_TO_LINEAR[Int(cd![i + c])] * a : 0
                    let emLin = fa > 0 ? SRGB_TO_LINEAR[Int(fd![i + c])] * (1 + 1.15 * fGain) * fCov : 0
                    // Phosphor glows softer than fluorescent ink under UV: it keeps its colour at full charge.
                    let phLin = pa > 0 ? SRGB_TO_LINEAR[Int(pd![i + c])] * (1 + 0.3 * pGain) * pCov : 0
                    dst[i + c] = UInt8(linearToSrgb8(baseLin * (1 - cov * 0.5) + emLin + phLin))
                }
                dst[i + 3] = UInt8(Swift.min(255, Swift.max(Int(ca), Int(JS.round(Double(fa) * Swift.min(1, str))), Int(JS.round(Double(pa) * Swift.min(1, pg))))))
            }
            if let ft = finishTile(dst, 4, 0) {
                tiles[key] = (inputs, ft, [cTile, fTile, pTile, lTile].compactMap { $0 })
                out.set(key, ft)
            }
        }
        for k in Array(tiles.keys) where !keySet.contains(k) { tiles[k] = nil }
        return TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
    }

    public func spill(_ fluor: TiledSurface, _ uv: UvLightSettings) -> TiledSurface? {
        if !uv.on || uv.strength <= 0 || fluor.tiles.isEmpty { return nil }
        let fid = ObjectIdentifier(fluor)
        if let sc = spillCache, sc.fluorId == fid, sc.strength == uv.strength { return sc.surface }
        let s = computeUvSpill(fluor, uv.strength)
        spillCache = (fid, uv.strength, s, fluor)
        return s
    }

    /// The halo of glowing phosphor (`glowGain` `gain`), as the UV spill of fluorescent ink.
    public func glowSpill(_ phosphor: TiledSurface?, _ gain: Double) -> TiledSurface? {
        guard let phosphor, !phosphor.tiles.isEmpty, gain > 0 else { return nil }
        let g = JS.round(gain * 1000) / 1000
        let pid = ObjectIdentifier(phosphor)
        if let sc = glowSpillCache, sc.phosphorId == pid, sc.gain == g { return sc.surface }
        let s = computeUvSpill(phosphor, g)
        glowSpillCache = (pid, g, s, phosphor)
        return s
    }
}

public let HEAT_SCALE = 4
public let HEAT_DIFFUSION = 0.18
public let HEAT_COOLING = 0.03
public let HEAT_DRY_THRESHOLD = 0.5

public final class HeatField {
    public var width: Int
    public var height: Int
    public var gridWidth: Int
    public var gridHeight: Int
    public var cells: [Double]
    public var max: Double
    public var revision: Int

    public init(width: Int, height: Int, gridWidth: Int, gridHeight: Int, cells: [Double], max: Double = 0, revision: Int = 0) {
        self.width = width
        self.height = height
        self.gridWidth = gridWidth
        self.gridHeight = gridHeight
        self.cells = cells
        self.max = max
        self.revision = revision
    }
}

public struct HeatSample: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var temperature: Double

    public var json: JSONValue {
        ["x": .number(x), "y": .number(y), "temperature": .number(temperature)]
    }
}

public struct HeatStats: Equatable, Sendable {
    public var max: Double
    public var mean: Double
    public var hotCells: Int
    public var bounds: RasterRect?

    public var json: JSONObject {
        ["max": .number(max), "mean": .number(mean), "hotCells": .number(Double(hotCells)), "bounds": rectJSON(bounds)]
    }
}

public func createHeatField(_ width: Int, _ height: Int) -> HeatField {
    let gw = Swift.max(1, Int(JS.ceil(Double(width) / Double(HEAT_SCALE))))
    let gh = Swift.max(1, Int(JS.ceil(Double(height) / Double(HEAT_SCALE))))
    return HeatField(width: width, height: height, gridWidth: gw, gridHeight: gh, cells: [Double](repeating: 0, count: gw * gh), max: 0, revision: 0)
}

public func cloneHeatField(_ field: HeatField) -> HeatField {
    HeatField(width: field.width, height: field.height, gridWidth: field.gridWidth, gridHeight: field.gridHeight, cells: field.cells, max: field.max, revision: field.revision)
}

private func distToSegment(_ px: Double, _ py: Double, _ ax: Double, _ ay: Double, _ bx: Double, _ by: Double) -> Double {
    let dx = bx - ax
    let dy = by - ay
    let len2 = dx * dx + dy * dy
    if len2 <= 1e-9 { return JS.hypot(px - ax, py - ay) }
    let t = Swift.min(1, Swift.max(0, ((px - ax) * dx + (py - ay) * dy) / len2))
    return JS.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

public func heatStats(_ field: HeatField?) -> HeatStats {
    guard let field else { return HeatStats(max: 0, mean: 0, hotCells: 0, bounds: nil) }
    var max = 0.0
    var sum = 0.0
    var hot = 0
    let n = field.cells.count
    for v in field.cells {
        if v > max { max = v }
        sum += v
        if v >= 0.05 { hot += 1 }
    }
    field.max = round3(max)
    return HeatStats(
        max: field.max,
        mean: n > 0 ? round3(sum / Double(n)) : 0,
        hotCells: hot,
        bounds: hot > 0 ? hotCellsBounds(field, 0.05) : nil
    )
}

public func hotCellsBounds(_ field: HeatField, _ threshold: Double = HEAT_DRY_THRESHOLD) -> RasterRect? {
    var x0 = field.gridWidth
    var y0 = field.gridHeight
    var x1 = -1
    var y1 = -1
    for cy in 0..<field.gridHeight {
        for cx in 0..<field.gridWidth {
            if field.cells[cy * field.gridWidth + cx] >= threshold {
                if cx < x0 { x0 = cx }
                if cy < y0 { y0 = cy }
                if cx > x1 { x1 = cx }
                if cy > y1 { y1 = cy }
            }
        }
    }
    if x1 < x0 { return nil }
    let rx = x0 * HEAT_SCALE
    let ry = y0 * HEAT_SCALE
    let rw = Swift.min(field.width - rx, (x1 - x0 + 1) * HEAT_SCALE)
    let rh = Swift.min(field.height - ry, (y1 - y0 + 1) * HEAT_SCALE)
    return rw > 0 && rh > 0 ? RasterRect(x: rx, y: ry, width: rw, height: rh) : nil
}

public func paintHeatField(_ field: HeatField, _ points: [Point2], radius: Double = 32, temperature: Double = 0.85) -> (bounds: RasterRect, stats: HeatStats) {
    let r = Swift.min(512, Swift.max(1, radius))
    let temp = Swift.min(1, Swift.max(0, temperature))
    let gw = field.gridWidth
    let gh = field.gridHeight
    var minCx = gw
    var minCy = gh
    var maxCx = -1
    var maxCy = -1
    let segCount = Swift.max(1, points.count - 1)
    for s in 0..<segCount {
        let a = points[s]
        let b = points[Swift.min(points.count - 1, s + 1)]
        let x0 = Swift.max(0, Int(JS.floor((Swift.min(a.x, b.x) - r) / Double(HEAT_SCALE))))
        let y0 = Swift.max(0, Int(JS.floor((Swift.min(a.y, b.y) - r) / Double(HEAT_SCALE))))
        let x1 = Swift.min(gw - 1, Int(JS.ceil((Swift.max(a.x, b.x) + r) / Double(HEAT_SCALE))))
        let y1 = Swift.min(gh - 1, Int(JS.ceil((Swift.max(a.y, b.y) + r) / Double(HEAT_SCALE))))
        if y0 <= y1 && x0 <= x1 {
            for cy in y0...y1 {
                let gy = (Double(cy) + 0.5) * Double(HEAT_SCALE)
                for cx in x0...x1 {
                    let gx = (Double(cx) + 0.5) * Double(HEAT_SCALE)
                    let d = distToSegment(gx, gy, a.x, a.y, b.x, b.y)
                    if d >= r { continue }
                    let u = 1 - d / r
                    let w = u * u * (3 - 2 * u)
                    let idx = cy * gw + cx
                    let cur = field.cells[idx]
                    let next = cur + (temp - cur) * w
                    field.cells[idx] = next < 1e-4 ? 0 : Swift.min(1, Swift.max(0, next))
                    if cx < minCx { minCx = cx }
                    if cy < minCy { minCy = cy }
                    if cx > maxCx { maxCx = cx }
                    if cy > maxCy { maxCy = cy }
                }
            }
        }
    }
    field.revision += 1
    let bounds: RasterRect
    if maxCx >= minCx {
        bounds = RasterRect(
            x: minCx * HEAT_SCALE,
            y: minCy * HEAT_SCALE,
            width: Swift.min(field.width - minCx * HEAT_SCALE, (maxCx - minCx + 1) * HEAT_SCALE),
            height: Swift.min(field.height - minCy * HEAT_SCALE, (maxCy - minCy + 1) * HEAT_SCALE)
        )
    } else {
        bounds = RasterRect(x: 0, y: 0, width: 0, height: 0)
    }
    return (bounds, heatStats(field))
}

/// A heat source a surface holds on the canvas (#963): a soft disc kept at least this warm.
public struct HeatSource: Equatable, Sendable {
    public var x: Double
    public var y: Double
    /// Radius in document pixels, 1..512.
    public var radius: Double
    /// Temperature at the centre, 0..1; it falls off smoothly to 0 at the radius.
    public var temperature: Double

    public init(x: Double, y: Double, radius: Double, temperature: Double) {
        self.x = x
        self.y = y
        self.radius = radius
        self.temperature = temperature
    }
}

/// Holds each source's disc at least as warm as the source (a smoothstep fall-off from
/// `temperature` at the centre to 0 at `radius`); cells already warmer are left alone. Returns
/// whether any cell changed.
@discardableResult
public func holdHeatSources(_ field: HeatField, _ sources: [HeatSource]) -> Bool {
    var cells = field.cells
    let changed = holdHeatSources(&cells, gridWidth: field.gridWidth, gridHeight: field.gridHeight, sources)
    if changed {
        field.cells = cells
        field.revision += 1
    }
    return changed
}

private func holdHeatSources(_ cells: inout [Double], gridWidth gw: Int, gridHeight gh: Int, _ sources: [HeatSource]) -> Bool {
    var changed = false
    for s in sources {
        let r = Swift.min(512, Swift.max(1, s.radius))
        let temp = Swift.min(1, Swift.max(0, s.temperature))
        if temp <= 0 { continue }
        let x0 = Swift.max(0, Int(JS.floor((s.x - r) / Double(HEAT_SCALE))))
        let y0 = Swift.max(0, Int(JS.floor((s.y - r) / Double(HEAT_SCALE))))
        let x1 = Swift.min(gw - 1, Int(JS.ceil((s.x + r) / Double(HEAT_SCALE))))
        let y1 = Swift.min(gh - 1, Int(JS.ceil((s.y + r) / Double(HEAT_SCALE))))
        if y1 < y0 || x1 < x0 { continue }
        for cy in y0...y1 {
            let gy = (Double(cy) + 0.5) * Double(HEAT_SCALE)
            for cx in x0...x1 {
                let gx = (Double(cx) + 0.5) * Double(HEAT_SCALE)
                let d = JS.hypot(gx - s.x, gy - s.y)
                if d >= r { continue }
                let u = 1 - d / r
                let t = temp * u * u * (3 - 2 * u)
                let idx = cy * gw + cx
                if t >= 1e-4 && t > cells[idx] {
                    cells[idx] = t
                    changed = true
                }
            }
        }
    }
    return changed
}

/// Advances the heat field by `steps` iterations of diffusion and cooling. `sources` (a surface's
/// heat sources) are held after every step, so the canvas settles around them.
public func advanceHeatField(_ field: HeatField, steps: Int = 10, sources: [HeatSource] = []) -> HeatStats {
    let n = Swift.min(1000, Swift.max(1, steps))
    let gw = field.gridWidth
    let gh = field.gridHeight
    var src = field.cells
    var dst = [Double](repeating: 0, count: src.count)
    let decay = 1 - HEAT_COOLING
    for _ in 0..<n {
        for y in 0..<gh {
            let yUp = Swift.max(0, y - 1) * gw
            let yCur = y * gw
            let yDn = Swift.min(gh - 1, y + 1) * gw
            for x in 0..<gw {
                let xL = Swift.max(0, x - 1)
                let xR = Swift.min(gw - 1, x + 1)
                let c = src[yCur + x]
                let avg = (src[yCur + xL] + src[yCur + xR] + src[yUp + x] + src[yDn + x]) * 0.25
                let v = (c + HEAT_DIFFUSION * (avg - c)) * decay
                dst[yCur + x] = v < 1e-4 ? 0 : v
            }
        }
        swap(&src, &dst)
        if !sources.isEmpty { _ = holdHeatSources(&src, gridWidth: gw, gridHeight: gh, sources) }
    }
    field.cells = src
    field.revision += 1
    return heatStats(field)
}

public func clearHeatField(_ field: HeatField) -> Bool {
    var had = false
    for i in 0..<field.cells.count where field.cells[i] > 0 {
        had = true
        field.cells[i] = 0
    }
    field.max = 0
    if had { field.revision += 1 }
    return had
}

public func sampleHeatAt(_ field: HeatField, _ x: Double, _ y: Double) -> Double {
    let gx = x / Double(HEAT_SCALE) - 0.5
    let gy = y / Double(HEAT_SCALE) - 0.5
    let gw = field.gridWidth
    let gh = field.gridHeight
    let x0 = Swift.max(0, Swift.min(gw - 1, Int(JS.floor(gx))))
    let y0 = Swift.max(0, Swift.min(gh - 1, Int(JS.floor(gy))))
    let x1 = Swift.max(0, Swift.min(gw - 1, x0 + 1))
    let y1 = Swift.max(0, Swift.min(gh - 1, y0 + 1))
    let fx = Swift.min(1, Swift.max(0, gx - JS.floor(gx)))
    let fy = Swift.min(1, Swift.max(0, gy - JS.floor(gy)))
    let c00 = field.cells[y0 * gw + x0]
    let c10 = field.cells[y0 * gw + x1]
    let c01 = field.cells[y1 * gw + x0]
    let c11 = field.cells[y1 * gw + x1]
    let top = c00 * (1 - fx) + c10 * fx
    let bot = c01 * (1 - fx) + c11 * fx
    return top * (1 - fy) + bot * fy
}

public func shiftHeatField(_ field: HeatField, _ dx: Int, _ dy: Int, _ newWidth: Int, _ newHeight: Int) -> HeatField {
    let next = createHeatField(newWidth, newHeight)
    for cy in 0..<next.gridHeight {
        let docY = (Double(cy) + 0.5) * Double(HEAT_SCALE) - Double(dy)
        if docY < 0 || docY >= Double(field.height) { continue }
        for cx in 0..<next.gridWidth {
            let docX = (Double(cx) + 0.5) * Double(HEAT_SCALE) - Double(dx)
            if docX < 0 || docX >= Double(field.width) { continue }
            next.cells[cy * next.gridWidth + cx] = sampleHeatAt(field, docX, docY)
        }
    }
    next.revision = field.revision + 1
    _ = heatStats(next)
    return next
}

/// Tile cache for thermochromic colour shifting on one layer. Each entry holds the tiles it was made
/// from (`keep`), so their `ObjectIdentifier`s can't be reused by other tiles while it exists.
public final class ThermoCache {
    private var tiles: [TileKey: (cId: ObjectIdentifier, tId: ObjectIdentifier, ox: Int, oy: Int, rev: Int, tile: Tile, keep: (Tile, Tile))] = [:]

    public init() {}

    public func render(_ color: TiledSurface, _ thermo: TiledSurface?, _ offset: LayerOffset, _ heat: HeatField) -> TiledSurface {
        guard let thermo, !thermo.tiles.isEmpty else { return color }
        guard heat.cells.contains(where: { $0 > 0 }) else { return color }
        var out = color.tiles
        let keySet = Set(color.tiles.keys)
        for (key, cTile) in color.tiles {
            guard let tTile = thermo.tiles.get(key) else { continue }
            let cId = ObjectIdentifier(cTile)
            let tId = ObjectIdentifier(tTile)
            if let cached = tiles[key], cached.cId == cId, cached.tId == tId, cached.ox == offset.x, cached.oy == offset.y, cached.rev == heat.revision {
                out.set(key, cached.tile)
                continue
            }
            let (tx, ty) = tileCoord(key)
            let cd = expand4(cTile)
            let td = expand4(tTile)
            var dst = cd
            let band = 0.12
            for y in 0..<TILE {
                let docY = Double(ty * TILE + y + offset.y) + 0.5
                for x in 0..<TILE {
                    let i = (y * TILE + x) * 4
                    let ca = cd[i + 3]
                    let thByte = td[i + 3]
                    if ca == 0 || thByte == 0 { continue }
                    let docX = Double(tx * TILE + x + offset.x) + 0.5
                    let temp = sampleHeatAt(heat, docX, docY)
                    if temp <= 0 { continue }
                    let threshold = Double(thByte) / 255
                    let u = Swift.min(1, Swift.max(0, (temp - (threshold - band)) / (2 * band)))
                    let t = u * u * (3 - 2 * u)
                    if t <= 0 { continue }
                    dst[i] = JS.u8c(JS.round(Double(cd[i]) * (1 - t) + Double(td[i]) * t))
                    dst[i + 1] = JS.u8c(JS.round(Double(cd[i + 1]) * (1 - t) + Double(td[i + 1]) * t))
                    dst[i + 2] = JS.u8c(JS.round(Double(cd[i + 2]) * (1 - t) + Double(td[i + 2]) * t))
                }
            }
            let shaded = Tile(data: dst, uniform: nil)
            tiles[key] = (cId, tId, offset.x, offset.y, heat.revision, shaded, (cTile, tTile))
            out.set(key, shaded)
        }
        for k in Array(tiles.keys) where !keySet.contains(k) { tiles[k] = nil }
        return TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
    }
}

func fluorToJSON(_ fluor: TiledSurface?) -> JSONValue? {
    guard let fluor, let b = fluor.bounds else { return nil }
    return ["rect": b.json, "fluor": .string(pngDataUrl(b.width, b.height, readRegion(fluor, b), 4))]
}

func thermoToJSON(_ thermo: TiledSurface?) -> JSONValue? {
    guard let thermo, let b = thermo.bounds else { return nil }
    return ["rect": b.json, "thermo": .string(pngDataUrl(b.width, b.height, readRegion(thermo, b), 4))]
}

/// Saved form → fluorescence channel (`fluorFromJSON`); throws a sentence when it cannot be read.
func fluorFromJSON(_ raw: JSONValue) throws -> TiledSurface {
    guard let r = raw.objectValue, jsTruthy(r["rect"]), let url = r["fluor"]?.stringValue
    else { throw PaintEditorError("not a saved fluorescence channel") }
    guard let parsed = parseDataUrl(url) else { throw PaintEditorError("the fluorescence channel is not a PNG data URL") }
    let img = try decodePng(parsed.bytes)
    return try surfaceAtSavedRect(r["rect"], width: img.width, height: img.height, data: img.data, channels: 4)
}

/// Saved form → thermochromic channel (`thermoFromJSON`); throws a sentence when it cannot be read.
func thermoFromJSON(_ raw: JSONValue) throws -> TiledSurface {
    guard let r = raw.objectValue, jsTruthy(r["rect"]), let url = r["thermo"]?.stringValue
    else { throw PaintEditorError("not a saved thermochromic channel") }
    guard let parsed = parseDataUrl(url) else { throw PaintEditorError("the thermochromic channel is not a PNG data URL") }
    let img = try decodePng(parsed.bytes)
    return try surfaceAtSavedRect(r["rect"], width: img.width, height: img.height, data: img.data, channels: 4)
}

func heatToJSON(_ field: HeatField?) -> JSONValue? {
    guard let field, field.cells.contains(where: { $0 > 0 }) else { return nil }
    return [
        "gridWidth": .number(Double(field.gridWidth)),
        "gridHeight": .number(Double(field.gridHeight)),
        "cells": .array(field.cells.map { .number(JS.round($0 * 10000) / 10000) }),
    ]
}

func heatFromJSON(_ raw: JSONValue?, width: Int, height: Int) -> HeatField? {
    guard let r = raw?.objectValue,
          let gw = r["gridWidth"]?.finite.map({ Int(JS.round($0)) }),
          let gh = r["gridHeight"]?.finite.map({ Int(JS.round($0)) }),
          let cells = r["cells"]?.arrayValue else {
        return nil
    }
    let field = createHeatField(width, height)
    if gw == field.gridWidth && gh == field.gridHeight && cells.count == field.cells.count {
        for i in 0..<field.cells.count {
            let v = cells[i].finite ?? 0
            field.cells[i] = Swift.min(1, Swift.max(0, v))
        }
        field.revision = 1
        _ = heatStats(field)
    }
    return field
}

extension PaintDocumentState {
    func settingFluor(_ layerId: String, _ next: TiledSurface?) {
        guard let next else { return }
        var out = fluor ?? OrderedMap()
        if !next.tiles.isEmpty { out.set(layerId, next) } else { _ = out.delete(layerId) }
        fluor = out
    }

    func removingFluor(_ ids: [String]) {
        guard var f = fluor, ids.contains(where: { f.has($0) }) else { return }
        for id in ids { _ = f.delete(id) }
        fluor = f
    }

    func settingThermo(_ layerId: String, _ next: TiledSurface?) {
        guard let next else { return }
        var out = thermo ?? OrderedMap()
        if !next.tiles.isEmpty { out.set(layerId, next) } else { _ = out.delete(layerId) }
        thermo = out
    }

    func removingThermo(_ ids: [String]) {
        guard var t = thermo, ids.contains(where: { t.has($0) }) else { return }
        for id in ids { _ = t.delete(id) }
        thermo = t
    }
}
