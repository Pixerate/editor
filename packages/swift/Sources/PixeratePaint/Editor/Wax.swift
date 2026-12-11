import Foundation
import PixerateCore
import PixerateRaster

/**
 * Encaustic wax (`paint-editor/wax.ts`, #1082): thick paint that melts where the canvas is hot,
 * flows and blends while molten, and sets again as it cools.
 *
 * A stroke with `encaustic` lays impasto relief as usual and records, in `ThickChannels.wax`
 * (4 channels, layer space: R amount, G melt point, B flow, A blend; each 0..255), which pixels are
 * wax and how that wax behaves. It shares puff paint's buffer (`PuffBuffer`), so it is laid,
 * erased, saved, moved and warped like puff's channel.
 *
 * `meltWax` runs beside `bakePuff` on every heat step (`paint_heat`, `advance_heat`). Where the
 * heat field is past a pixel's melt point the wax is molten, by `f` 0..1 over `WAX_RAMP`; molten
 * neighbours exchange height and colour in symmetric fluxes, so the wax keeps its volume and its
 * paint. Remelted wax ends glossier. Nothing is spent: wax that cools sets as it is and melts again
 * the next time it is heated. Wax flows only into wax.
 */

/// Temperature above the melt point at which wax is fully molten (0..1).
public let WAX_RAMP = 0.15
/// Gloss (0..255) fused wax tends to.
public let WAX_FUSED_GLOSS = 190.0
/// Share of the way to `WAX_FUSED_GLOSS` a fully molten pixel moves per heat step.
private let WAX_GLOSS_RATE = 0.3
/// Most relaxation passes one heat step runs.
public let MAX_WAX_PASSES = 32
/// Wax relaxation passes per `paint_heat` call.
let WAX_PASSES_PER_HEAT = 12
/// Each molten neighbour pair exchanges this share of its difference per pass, at full flow or blend.
private let WAX_FLUX = 0.24

/// An empty wax channel.
public func emptyWax() -> TiledSurface { emptyPuff() }

/// The bytes (G melt, B flow, A blend) a wax stroke records per pixel.
public func waxBytes(_ e: EncausticSettings) -> (Double, Double, Double) {
    (puffThresholdByte(e.melt), JS.round(e.flow * 255), JS.round(e.blend * 255))
}

/// The melt temperature (0..1) a wax melt byte stands for.
public func waxMeltOf(_ byte: Double) -> Double { puffThresholdOf(byte) }

/// What heating a layer's wax did.
public struct WaxMelt {
    /// The layer's colour with molten colours blended.
    public var color: TiledSurface
    /// The thick channels with molten relief levelled and fused wax glossier.
    public var thick: ThickChannels
    /// Document-space bounds of the pixels that melted.
    public var bounds: RasterRect
    /// How many pixels melted (any amount).
    public var pixels: Int
}

/**
 * Melts the wax where `field` is past each pixel's melt point and lets it flow for `passes`
 * relaxation passes (1..`MAX_WAX_PASSES`). Returns nil when nothing melted. `offset` is the
 * layer's offset (layer pixel + offset = document pixel).
 */
public func meltWax(_ color: TiledSurface, _ ch: ThickChannels, _ offset: LayerOffset, _ field: HeatField, passes: Double = 1) -> WaxMelt? {
    guard let wax = ch.wax, !wax.tiles.isEmpty, field.max > 0 else { return nil }
    let n = Swift.max(1, Swift.min(MAX_WAX_PASSES, Int(JS.round(passes))))
    // The molten pixels' bounds, in layer space.
    var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
    for (key, tile) in wax.tiles {
        if tile.uniform == 0 { continue }
        let (tx, ty) = tileCoord(key)
        let d = readRegion(wax, RasterRect(x: tx * TILE, y: ty * TILE, width: TILE, height: TILE))
        for yy in 0..<TILE {
            for xx in 0..<TILE {
                let i = (yy * TILE + xx) * 4
                if d[i] == 0 { continue }
                let lx = tx * TILE + xx
                let ly = ty * TILE + yy
                if sampleHeatAt(field, Double(lx + offset.x) + 0.5, Double(ly + offset.y) + 0.5) <= waxMeltOf(Double(d[i + 1])) { continue }
                if lx < x0 { x0 = lx }
                if ly < y0 { y0 = ly }
                if lx > x1 { x1 = lx }
                if ly > y1 { y1 = ly }
            }
        }
    }
    if x0 > x1 { return nil }
    let rect = RasterRect(x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1)
    let w = rect.width
    let h = rect.height
    let W = readRegion(wax, rect)
    let Hb = readRegion(ch.height, rect)
    let M = readRegion(ch.material, rect)
    let Cb = readRegion(color, rect)
    let size = w * h
    // Molten share, and the flow and blend it brings, per pixel.
    var f = [Double](repeating: 0, count: size)
    var flow = [Double](repeating: 0, count: size)
    var blend = [Double](repeating: 0, count: size)
    var pixels = 0
    for p in 0..<size {
        let i = p * 4
        if W[i] == 0 { continue }
        let temp = sampleHeatAt(field, Double(rect.x + p % w + offset.x) + 0.5, Double(rect.y + p / w + offset.y) + 0.5)
        let m = Swift.max(0, Swift.min(1, (temp - waxMeltOf(Double(W[i + 1]))) / WAX_RAMP))
        if m <= 0 { continue }
        f[p] = m * (Double(W[i]) / 255)
        flow[p] = f[p] * (Double(W[i + 2]) / 255)
        blend[p] = f[p] * (Double(W[i + 3]) / 255)
        pixels += 1
    }
    // Height and premultiplied colour, relaxed in symmetric fluxes between molten neighbours.
    var H = [Double](repeating: 0, count: size)
    var P = [Double](repeating: 0, count: size * 4)
    for p in 0..<size {
        H[p] = Double(Hb[p])
        let a = Double(Cb[p * 4 + 3])
        P[p * 4 + 3] = a
        for j in 0..<3 { P[p * 4 + j] = (Double(Cb[p * 4 + j]) * a) / 255 }
    }
    var dH = [Double](repeating: 0, count: size)
    var dP = [Double](repeating: 0, count: size * 4)
    for _ in 0..<n {
        for k in 0..<size { dH[k] = 0 }
        for k in 0..<(size * 4) { dP[k] = 0 }
        for y in 0..<h {
            for x in 0..<w {
                let p = y * w + x
                if f[p] <= 0 { continue }
                // Right and down neighbours: each molten pair once.
                for k in 0..<2 {
                    let q = k == 0 ? (x + 1 < w ? p + 1 : -1) : (y + 1 < h ? p + w : -1)
                    if q < 0 || f[q] <= 0 { continue }
                    let kh = WAX_FLUX * Swift.min(flow[p], flow[q])
                    if kh > 0 {
                        let t = kh * (H[q] - H[p])
                        dH[p] += t
                        dH[q] -= t
                    }
                    let kc = WAX_FLUX * Swift.min(blend[p], blend[q])
                    if kc > 0 {
                        for j in 0..<4 {
                            let t = kc * (P[q * 4 + j] - P[p * 4 + j])
                            dP[p * 4 + j] += t
                            dP[q * 4 + j] -= t
                        }
                    }
                }
            }
        }
        for p in 0..<size {
            H[p] += dH[p]
            for j in 0..<4 { P[p * 4 + j] += dP[p * 4 + j] }
        }
    }
    var Ho = Hb
    var Mo = M
    var Co = Cb
    for p in 0..<size {
        if f[p] <= 0 { continue }
        Ho[p] = JS.u8c(JS.round(H[p]))
        let a = P[p * 4 + 3]
        let ar = JS.u8c(JS.round(a))
        Co[p * 4 + 3] = ar
        for j in 0..<3 { Co[p * 4 + j] = ar > 0 ? JS.u8c(JS.round((P[p * 4 + j] * 255) / a)) : 0 }
        // Fused wax ends glossier; wax with no material yet starts at the satin default.
        let i = p * 4
        let gloss = Mo[i + 3] == 0 ? 77.0 : Double(Mo[i])
        Mo[i] = JS.u8c(JS.round(gloss + (WAX_FUSED_GLOSS - gloss) * WAX_GLOSS_RATE * f[p]))
        if Mo[i + 3] == 0 { Mo[i + 3] = 255 }
    }
    var thick = ch
    thick.height = writeRegion(ch.height, rect, Ho)
    thick.material = writeRegion(ch.material, rect, Mo)
    return WaxMelt(
        color: writeRegion(color, rect, Co),
        thick: thick,
        bounds: RasterRect(x: rect.x + offset.x, y: rect.y + offset.y, width: w, height: h),
        pixels: pixels
    )
}
