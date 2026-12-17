import Foundation
import PixerateCore
import PixerateRaster

/**
 * Puff paint (`paint-editor/puff.ts`): thick paint that swells into a raised, matte, foamy bead
 * when heated, as fabric puff paint does under an iron or a heat gun.
 *
 * A stroke with `puff` lays its unpuffed charge in `ThickChannels.puff` (4 channels, layer space:
 * R charge 0..255, G expansion, B threshold, A foam; each 0..255 for 0..1) alongside the paint.
 * When the canvas heat field (`paint_heat`, `advance_heat`) passes a pixel's threshold, `bakePuff`
 * spends that pixel's charge: the height rises into a soft dome with a foamy texture, the material
 * turns matte and the paint a little paler. Puffing is a one-way change baked into the ordinary
 * height, material and colour, so the lighting draws it as any thick paint and a pixel never puffs
 * twice. The foam comes from a hash of the pixel in layer space, so every implementation bakes the
 * same bead.
 */

/// Share of the room above the paint (to height 255) a full charge at full expansion swells into.
public let PUFF_RISE = 0.8
/// Temperature above the threshold at which a pixel has puffed all the way (0..1).
public let PUFF_RAMP = 0.15
/// Threshold byte 0..255 maps to this temperature range.
private let THRESHOLD_MIN = 0.05
private let THRESHOLD_SPAN = 0.9
/// How much of the low relief under it a full puff levels (the foam swells over brush ridges).
private let PUFF_LEVEL = 0.6
/// Gloss (0..255) a fully puffed pixel ends at: matte foam.
private let PUFF_GLOSS = 10.0
/// Gloss (0..255) a fully puffed marshmallow pixel ends at: soft satin skin.
public let PUFF_MARSHMALLOW_GLOSS = 44.0
/// How much paler fully puffed paint turns (0..1 toward white).
private let PUFF_PALE = 0.2
/// Size of the foam's cells in pixels.
private let FOAM_CELL = 4.0
/// Size of macro pillowed foam lobes in pixels.
private let LOBE_CELL = 11.0
/// Cell size (px) of smooth billowing marshmallow blobs.
private let MARSHMALLOW_CELL = 16.0

/// An empty puff channel.
public func emptyPuff() -> TiledSurface { emptySurface(4, 0) }

/// The temperature (0..1) a puff threshold byte stands for.
public func puffThresholdOf(_ byte: Double) -> Double {
    THRESHOLD_MIN + (byte / 255) * THRESHOLD_SPAN
}

/// The byte (0..255) for a puff `threshold` setting (0..1).
public func puffThresholdByte(_ threshold: Double) -> Double {
    JS.round(Swift.max(0, Swift.min(1, (threshold - THRESHOLD_MIN) / THRESHOLD_SPAN)) * 255)
}

/**
 * The foam's bubbles at layer pixel `(x, y)`: 1 at a bubble's centre falling to 0 at its rim
 * (a dome over the nearest of points jittered one per `FOAM_CELL` square), so foam reads as
 * packed round cells.
 */
public func puffFoamAt(_ x: Int, _ y: Int) -> Double {
    let fx = Double(x) / FOAM_CELL
    let fy = Double(y) / FOAM_CELL
    let cx = Int(JS.floor(fx))
    let cy = Int(JS.floor(fy))
    var best = Double.infinity
    for j in -1...1 {
        for i in -1...1 {
            let px = Double(cx + i) + 0.15 + 0.7 * PixerateRandom.hash2(cx + i, cy + j, 0x9F1)
            let py = Double(cy + j) + 0.15 + 0.7 * PixerateRandom.hash2(cx + i, cy + j, 0x9F2)
            let d = (px - fx) * (px - fx) + (py - fy) * (py - fy)
            if d < best { best = d }
        }
    }
    return Swift.max(0, 1 - best / 0.5)
}

/// Polynomial smooth maximum (`k` = blend radius; returns `max(a, b)` when `k <= 0`).
public func puffSmax(_ a: Double, _ b: Double, _ k: Double) -> Double {
    if k <= 0 { return Swift.max(a, b) }
    let h = Swift.max(0.0, Swift.min(1.0, 0.5 + (0.5 * (b - a)) / k))
    return a + (b - a) * h + k * h * (1.0 - h)
}

/// Coarse smooth marshmallow metaball field at layer pixel `(x, y)` (`MARSHMALLOW_CELL = 16`).
public func puffMarshmallowAt(_ x: Int, _ y: Int) -> (dome: Double, crease: Double) {
    let fx = Double(x) / MARSHMALLOW_CELL
    let fy = Double(y) / MARSHMALLOW_CELL
    let cx = Int(JS.floor(fx))
    let cy = Int(JS.floor(fy))
    var fused = 0.0
    var top1 = 0.0
    var top2 = 0.0
    let rad2 = 0.85
    for j in -1...1 {
        for i in -1...1 {
            let px = Double(cx + i) + 0.12 + 0.76 * PixerateRandom.hash2(cx + i, cy + j, 0x9FA)
            let py = Double(cy + j) + 0.12 + 0.76 * PixerateRandom.hash2(cx + i, cy + j, 0x9FB)
            let dx = px - fx
            let dy = py - fy
            let d2 = dx * dx + dy * dy
            if d2 >= rad2 { continue }
            let lobe = Swift.max(0.0, 1.0 - d2 / rad2).squareRoot()
            fused = fused == 0.0 ? lobe : puffSmax(fused, lobe, 0.22)
            if lobe > top1 {
                top2 = top1
                top1 = lobe
            } else if lobe > top2 {
                top2 = lobe
            }
        }
    }
    let dome = Swift.max(0.0, Swift.min(1.0, fused))
    let crease = top2 > 0.08 ? Swift.max(0.0, Swift.min(1.0, 1.0 - (top1 - top2) / 0.24)) : 0.0
    return (dome, crease * crease)
}

/// Coarse foam lobes at layer pixel `(x, y)` (`LOBE_CELL = 11`): broader pillowing beneath the fine pores.
public func puffLobeAt(_ x: Int, _ y: Int) -> Double {
    let fx = Double(x) / LOBE_CELL
    let fy = Double(y) / LOBE_CELL
    let cx = Int(JS.floor(fx))
    let cy = Int(JS.floor(fy))
    var best = Double.infinity
    for j in -1...1 {
        for i in -1...1 {
            let px = Double(cx + i) + 0.15 + 0.7 * PixerateRandom.hash2(cx + i, cy + j, 0x9F5)
            let py = Double(cy + j) + 0.15 + 0.7 * PixerateRandom.hash2(cx + i, cy + j, 0x9F6)
            let d = (px - fx) * (px - fx) + (py - fy) * (py - fy)
            if d < best { best = d }
        }
    }
    return Swift.max(0, 1 - best / 0.55)
}

/**
 * Live buffer for a stroke over a charge channel: deposits or erases unpuffed charge in
 * `ThickChannels.puff`, or encaustic wax in `ThickChannels.wax` (the same layout: R amount and three
 * setting bytes).
 */
public final class PuffBuffer {
    private var tiles = OrderedMap<TileKey, ByteTile>()
    private let base: TiledSurface
    private let offset: LayerOffset
    private let mask: PaintSelection?

    public init(_ base: TiledSurface, _ offset: LayerOffset = LayerOffset(x: 0, y: 0), _ mask: PaintSelection? = nil) {
        self.base = base
        self.offset = offset
        self.mask = mask
    }

    /// A tile nothing keeps: writes past the surface range land here and are dropped (#852).
    private lazy var outside = ByteTile([UInt8](repeating: 0, count: TILE * TILE * 4))

    private func maskAt(_ wx: Int, _ wy: Int) -> Double {
        guard let m = mask else { return 1 }
        return wx >= 0 && wy >= 0 && wx < m.width && wy < m.height ? Double(m.data[wy * m.width + wx]) / 255 : 0
    }

    private func tile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outside }
        if let t = tiles.get(key) { return t }
        let t = ByteTile(base.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4))
        tiles.set(key, t)
        return t
    }

    /**
     * Lays unpuffed charge over `rect` with per-pixel `coverage` (0..1) scaled by `strength` (0..1).
     * With the `dab` (centre and radius, document pixels) the charge is a dome over it, highest at the
     * centre, and overlapping dabs keep the higher charge, so a stroke lays a rounded bead; without
     * one it builds up toward full. The pixel's expansion, threshold and foam move toward this brush's
     * by the share of the charge it adds.
     */
    public func deposit(_ rect: RasterRect, _ coverage: [Float], _ strength: Double, _ puff: PuffSettings, dab: (x: Double, y: Double, radius: Double)? = nil) {
        if puff.expansion <= 0 { return }
        depositBytes(rect, coverage, strength, (JS.round(puff.expansion * 255), puffThresholdByte(puff.threshold), JS.round(puff.foam * 255)), dab: dab)
    }

    /// `deposit` with the three setting bytes (G, B, A) given directly.
    public func depositBytes(_ rect: RasterRect, _ coverage: [Float], _ strength: Double, _ bytes: (Double, Double, Double), dab: (x: Double, y: Double, radius: Double)? = nil) {
        if strength <= 0 { return }
        let (g, b, a) = bytes
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let cov = Double(coverage[p])
                let c = Swift.min(1, cov * strength * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - offset.x, ly = wy - offset.y
                let t = tile(lx >> 8, ly >> 8)
                let i = ((ly & 255) * TILE + (lx & 255)) * 4
                let prev = Double(t.data[i]) / 255
                let next: Double
                if let dab {
                    let dx = (Double(wx) + 0.5 - dab.x) / Swift.max(0.5, dab.radius)
                    let dy = (Double(wy) + 0.5 - dab.y) / Swift.max(0.5, dab.radius)
                    // A loaded tip lays a full bead: the dome is scaled by coverage, and only a thin load lowers it.
                    next = Swift.max(prev, Swift.max(0, 1 - dx * dx - dy * dy).squareRoot() * Swift.min(1, cov * maskAt(wx, wy)) * Swift.min(1, strength * 1.5))
                } else {
                    next = prev + c * (1 - prev)
                }
                if next <= prev { continue }
                let w = (next - prev) / next
                t.data[i] = JS.u8c(JS.round(next * 255))
                t.data[i + 1] = JS.u8c(JS.round(Double(t.data[i + 1]) + (g - Double(t.data[i + 1])) * w))
                t.data[i + 2] = JS.u8c(JS.round(Double(t.data[i + 2]) + (b - Double(t.data[i + 2])) * w))
                t.data[i + 3] = JS.u8c(JS.round(Double(t.data[i + 3]) + (a - Double(t.data[i + 3])) * w))
            }
        }
    }

    /// Erases unpuffed charge over `rect` by `coverage[p] * strength`.
    public func erase(_ rect: RasterRect, _ coverage: [Float], _ strength: Double) {
        if strength <= 0 { return }
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let c = Swift.min(1, Double(coverage[p]) * strength * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - offset.x, ly = wy - offset.y
                let key = tileKeyIn(lx >> 8, ly >> 8)
                if !tiles.has(key) && !base.tiles.has(key) { continue }
                let t = tile(lx >> 8, ly >> 8)
                let i = ((ly & 255) * TILE + (lx & 255)) * 4
                let r = JS.round(Double(t.data[i]) * (1 - c))
                if r <= 0 {
                    for j in 0..<4 { t.data[i + j] = 0 }
                } else {
                    t.data[i] = JS.u8c(r)
                }
            }
        }
    }

    public func surface() -> TiledSurface {
        var out = base.tiles
        for (k, d) in tiles {
            if let t = finishTile(d.data, 4, 0) { out.set(k, t) } else { _ = out.delete(k) }
        }
        return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
    }
}

/// What heating a layer's puff paint did.
public struct PuffBake {
    /// The layer's colour with puffed paint paler.
    public var color: TiledSurface
    /// The thick channels with the puff raised into height and matte material, and the spent charge gone.
    public var thick: ThickChannels
    /// Document-space bounds of the pixels that puffed.
    public var bounds: RasterRect
    /// How many pixels puffed (any amount).
    public var pixels: Int
}

/**
 * Spends the unpuffed charge where `field` is past each pixel's threshold: raises the height into
 * a foamy dome, turns the material matte and the colour paler. Returns nil when nothing puffed.
 * `offset` is the layer's offset (layer pixel + offset = document pixel).
 */
public func bakePuff(_ color: TiledSurface, _ ch: ThickChannels, _ offset: LayerOffset, _ field: HeatField) -> PuffBake? {
    guard let puff = ch.puff, !puff.tiles.isEmpty, field.max > 0 else { return nil }
    var puffOut = puff.tiles
    var puffStyleOut = (ch.puffStyle?.tiles.isEmpty ?? true) ? nil : ch.puffStyle!.tiles
    var heightOut = ch.height.tiles
    var materialOut = ch.material.tiles
    var colorOut = color.tiles
    var pixels = 0
    var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
    for (key, tile) in puff.tiles {
        let (tx, ty) = tileCoord(key)
        var p = tile.data
        var ps = puffStyleOut?.get(key)?.data
        var psChanged = false
        var h: [UInt8]? = nil
        var m: [UInt8]? = nil
        var c: [UInt8]? = nil
        var colorLoaded = false
        var changed = false
        for yy in 0..<TILE {
            for xx in 0..<TILE {
                let q = yy * TILE + xx
                let i = q * 4
                let charge = Double(p[i])
                if charge == 0 {
                    if ps != nil && ps![q] != 0 {
                        ps![q] = 0
                        psChanged = true
                    }
                    continue
                }
                let expansion = Double(p[i + 1]) / 255
                let threshold = puffThresholdOf(Double(p[i + 2]))
                let foam = Double(p[i + 3]) / 255
                let lx = tx * TILE + xx
                let ly = ty * TILE + yy
                let temp = sampleHeatAt(field, Double(lx + offset.x) + 0.5, Double(ly + offset.y) + 0.5)
                let f = Swift.max(0, Swift.min(1, (temp - threshold) / PUFF_RAMP))
                if f <= 0 { continue }
                // The charge this heat spends (a pixel heated part-way keeps the rest for more heat).
                let spent = Swift.max(1, JS.round(charge * f))
                let used = spent / 255
                let left = charge - spent
                let isMarshmallow = (ps?[q] ?? 0) > 127
                if left <= 0 {
                    for j in 0..<4 { p[i + j] = 0 }
                    if ps != nil && ps![q] != 0 {
                        ps![q] = 0
                        psChanged = true
                    }
                } else {
                    p[i] = JS.u8c(left)
                }
                changed = true
                if h == nil { h = heightOut.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE) }
                if m == nil { m = materialOut.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4) }
                if !colorLoaded {
                    c = colorOut.get(key)?.data
                    colorLoaded = true
                }
                let k = spent / charge
                let gloss = m![i + 3] == 0 ? 77.0 : Double(m![i])
                if isMarshmallow {
                    let mm = puffMarshmallowAt(lx, ly)
                    let dome = JS.pow(used, 0.72)
                    let lobe = 0.72 + 0.28 * mm.dome
                    let rise = Swift.max(0, dome * expansion * 0.92 * lobe)
                    let h0 = Double(h![q])
                    let base = h0 * (1 - 0.75 * k * (1 - h0 / 255))
                    h![q] = JS.u8c(Swift.max(h0, Swift.min(255, JS.round(base + (255 - base) * rise))))
                    m![i] = JS.u8c(JS.round(gloss + (PUFF_MARSHMALLOW_GLOSS - gloss) * k))
                    m![i + 1] = JS.u8c(JS.round(Double(m![i + 1]) * (1 - k)))
                    if m![i + 3] == 0 { m![i + 3] = 255 }
                    if c != nil && c![i + 3] > 0 {
                        let maxC = Swift.max(1.0, Double(c![i]), Double(c![i + 1]), Double(c![i + 2]))
                        let pale = 0.26 * (1 - mm.crease) * k
                        let sssW = Swift.min(0.85, (mm.crease * 0.9 + (1 - mm.dome) * 0.35) * k)
                        for j in 0..<3 {
                            let chC = Double(c![i + j])
                            let crownC = chC + (255 - chC) * pale
                            let sssC = chC * (0.62 + 0.28 * (chC / maxC))
                            c![i + j] = JS.u8c(JS.round(Swift.max(0, Swift.min(255, crownC * (1 - sssW) + sssC * sssW))))
                        }
                    }
                } else {
                    // Height: multi-scale pillowed dome broken by cellular pores and fine surface grain.
                    let dome = used * (1.35 - 0.35 * used)
                    let bubbles = puffFoamAt(lx, ly)
                    let lobe = puffLobeAt(lx, ly)
                    let pore = Swift.max(0, 1 - bubbles / 0.45)
                    let poreCarve = pore * pore
                    let grain = PixerateRandom.hash2(lx, ly, 0x9F3) - 0.5
                    let pillow = 0.88 + 0.12 * lobe.squareRoot()
                    let foamRelief = 1 - foam * (0.22 * (1 - bubbles.squareRoot()) + 0.42 * poreCarve)
                    // The foam swells the paint toward the top of the height range, so it ends higher than it was
                    // however thick it went on (brush ridges under it soften as it swells over them).
                    let rise = Swift.max(0, dome * expansion * PUFF_RISE * pillow * foamRelief + foam * 0.025 * grain * used)
                    let h0 = Double(h![q])
                    let base = h0 * (1 - PUFF_LEVEL * k * (1 - h0 / 255))
                    h![q] = JS.u8c(Swift.max(h0, Swift.min(255, JS.round(base + (255 - base) * rise))))
                    // Material: matte foam, no metal; a pixel with no material yet becomes solid matte. `k` is
                    // the share of this pixel's charge spent now.
                    m![i] = JS.u8c(JS.round(gloss + (PUFF_GLOSS - gloss) * k))
                    m![i + 1] = JS.u8c(JS.round(Double(m![i + 1]) * (1 - k)))
                    if m![i + 3] == 0 { m![i + 3] = 255 }
                    // Colour: the foam scatters light so peaks turn paler while deep carved pores catch cavity AO.
                    let poreAo = 1 - 0.28 * foam * poreCarve * k
                    if c != nil && c![i + 3] > 0 {
                        for j in 0..<3 {
                            let v = Double(c![i + j])
                            let pale = v + (255 - v) * PUFF_PALE * k
                            c![i + j] = JS.u8c(JS.round(pale * poreAo))
                        }
                    }
                }
                pixels += 1
                let dx = lx + offset.x
                let dy = ly + offset.y
                if dx < x0 { x0 = dx }
                if dy < y0 { y0 = dy }
                if dx > x1 { x1 = dx }
                if dy > y1 { y1 = dy }
            }
        }
        if !changed && !psChanged { continue }
        if let pt = finishTile(p, 4, 0) { puffOut.set(key, pt) } else { _ = puffOut.delete(key) }
        if psChanged, let psData = ps {
            if let pst = finishTile(psData, 1, 0) { puffStyleOut?.set(key, pst) } else { _ = puffStyleOut?.delete(key) }
        }
        if let h {
            if let ht = finishTile(h, 1, 0) { heightOut.set(key, ht) } else { _ = heightOut.delete(key) }
        }
        if let m {
            if let mt = finishTile(m, 4, 0) { materialOut.set(key, mt) } else { _ = materialOut.delete(key) }
        }
        if let c, let ct = finishTile(c, 4, color.defaultValue) { colorOut.set(key, ct) }
    }
    if pixels == 0 { return nil }
    var thick = ch
    thick.height = TiledSurface(channels: 1, tiles: heightOut, defaultValue: 0)
    thick.material = TiledSurface(channels: 4, tiles: materialOut, defaultValue: 0)
    thick.puff = TiledSurface(channels: 4, tiles: puffOut, defaultValue: 0)
    if let puffStyleOut {
        thick.puffStyle = puffStyleOut.isEmpty ? nil : TiledSurface(channels: 1, tiles: puffStyleOut, defaultValue: 0)
    }
    return PuffBake(
        color: TiledSurface(channels: 4, tiles: colorOut, defaultValue: color.defaultValue),
        thick: thick,
        bounds: RasterRect(x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1),
        pixels: pixels
    )
}

/// Bakes an auto-puffing (`puff.instant: true`) stroke's isolated `instantCharge` into `color`, `height`, and `material`, leaving `ch.puff` intact.
public func bakeInstantPuff(_ color: TiledSurface, _ ch: ThickChannels, _ instantCharge: TiledSurface) -> PuffBake? {
    guard !instantCharge.tiles.isEmpty else { return nil }
    var heightOut = ch.height.tiles
    var materialOut = ch.material.tiles
    var colorOut = color.tiles
    var pixels = 0
    var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
    for (key, tile) in instantCharge.tiles {
        let (tx, ty) = tileCoord(key)
        let p = tile.data
        var h: [UInt8]? = nil
        var m: [UInt8]? = nil
        var c: [UInt8]? = nil
        var colorLoaded = false
        var changed = false
        for yy in 0..<TILE {
            for xx in 0..<TILE {
                let q = yy * TILE + xx
                let i = q * 4
                let charge = Double(p[i])
                if charge == 0 { continue }
                let expansion = Double(p[i + 1]) / 255
                let foam = Double(p[i + 3]) / 255
                let lx = tx * TILE + xx
                let ly = ty * TILE + yy
                changed = true
                if h == nil { h = heightOut.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE) }
                if m == nil { m = materialOut.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4) }
                if !colorLoaded {
                    c = colorOut.get(key)?.data
                    colorLoaded = true
                }
                let used = charge / 255
                let dome = used * (1.35 - 0.35 * used)
                let bubbles = puffFoamAt(lx, ly)
                let lobe = puffLobeAt(lx, ly)
                let pore = Swift.max(0, 1 - bubbles / 0.45)
                let poreCarve = pore * pore
                let grain = PixerateRandom.hash2(lx, ly, 0x9F3) - 0.5
                let pillow = 0.88 + 0.12 * lobe.squareRoot()
                let foamRelief = 1 - foam * (0.22 * (1 - bubbles.squareRoot()) + 0.42 * poreCarve)
                let rise = Swift.max(0, dome * expansion * PUFF_RISE * pillow * foamRelief + foam * 0.025 * grain * used)
                let h0 = Double(h![q])
                let base = h0 * (1 - PUFF_LEVEL * (1 - h0 / 255))
                h![q] = JS.u8c(Swift.max(h0, Swift.min(255, JS.round(base + (255 - base) * rise))))
                m![i] = JS.u8c(PUFF_GLOSS)
                m![i + 1] = 0
                if m![i + 3] == 0 { m![i + 3] = 255 }
                let poreAo = 1 - 0.28 * foam * poreCarve
                if c != nil && c![i + 3] > 0 {
                    for j in 0..<3 {
                        let v = Double(c![i + j])
                        let pale = v + (255 - v) * PUFF_PALE
                        c![i + j] = JS.u8c(JS.round(pale * poreAo))
                    }
                }
                pixels += 1
                if lx < x0 { x0 = lx }
                if ly < y0 { y0 = ly }
                if lx > x1 { x1 = lx }
                if ly > y1 { y1 = ly }
            }
        }
        if !changed { continue }
        if let h {
            if let ht = finishTile(h, 1, 0) { heightOut.set(key, ht) } else { _ = heightOut.delete(key) }
        }
        if let m {
            if let mt = finishTile(m, 4, 0) { materialOut.set(key, mt) } else { _ = materialOut.delete(key) }
        }
        if let c, let ct = finishTile(c, 4, color.defaultValue) { colorOut.set(key, ct) }
    }
    if pixels == 0 { return nil }
    var thick = ch
    thick.height = TiledSurface(channels: 1, tiles: heightOut, defaultValue: 0)
    thick.material = TiledSurface(channels: 4, tiles: materialOut, defaultValue: 0)
    return PuffBake(
        color: TiledSurface(channels: 4, tiles: colorOut, defaultValue: color.defaultValue),
        thick: thick,
        bounds: RasterRect(x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1),
        pixels: pixels
    )
}

/// The puff-style mask without the tiles whose puff charge is gone (the eraser removed it), or nil
/// when none is left (`puff.ts`): `bakePuff` only visits puff tiles, so an orphaned style tile
/// would turn later porous puff paint there into marshmallow.
func prunePuffStyle(_ style: TiledSurface?, _ puff: TiledSurface) -> TiledSurface? {
    guard let style else { return nil }
    var tiles = OrderedMap<TileKey, Tile>()
    var dropped = false
    for (key, tile) in style.tiles {
        if puff.tiles.get(key) != nil { tiles.set(key, tile) } else { dropped = true }
    }
    if !dropped { return style }
    return tiles.isEmpty ? nil : TiledSurface(channels: 1, tiles: tiles, defaultValue: 0)
}
