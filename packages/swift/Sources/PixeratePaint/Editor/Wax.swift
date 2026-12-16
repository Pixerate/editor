import Foundation
import PixerateCore
import PixerateRaster

/**
 * Encaustic wax (`paint-editor/wax.ts`, #1082): thick paint that melts where the canvas is hot,
 * flows and blends while molten, runs out of its stroke, and sets again as it cools.
 *
 * A stroke with `encaustic` lays impasto relief as usual and records, in `ThickChannels.wax`
 * (4 channels, layer space: R amount, G melt point, B flow, A blend; each 0..255), which pixels are
 * wax and how that wax behaves. It shares puff paint's buffer (`PuffBuffer`), so it is laid,
 * erased, saved, moved and warped like puff's channel.
 *
 * `meltWax` runs beside `bakePuff` on every heat step (`paint_heat`, `advance_heat`). Where the
 * heat field is past a pixel's melt point the wax is molten, by `f` 0..1 over `WAX_RAMP`; molten
 * neighbours exchange height and colour in symmetric fluxes, so the wax keeps its volume and its
 * paint. Molten wax also runs out onto neighbouring pixels with no wax (bare paper or ordinary
 * paint), downhill on its relief, carrying its colour, height and settings there, so they become
 * wax too. It thins as it spreads and stops at `waxRunFloor` of its flow. On a tilted canvas it
 * drips instead: its downhill edge holds but for a few seeded lanes (`waxDripLane`), where it moves
 * on as an opaque bead (`waxDripBead`) fed down the lane by the wax above, until the canvas is too
 * cool to melt it.
 * Remelted wax ends glossier. Nothing is spent: wax that cools sets as it is and melts again the
 * next time it is heated.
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
/// Thinnest wax (height levels) the runniest wax (flow 1) runs out to; stiffer wax stops thicker (`waxRunFloor`).
public let WAX_RUN_FLOOR_MIN = 3.0
/// How much thicker than `WAX_RUN_FLOOR_MIN` the stiffest wax (flow 0) stops, in height levels.
public let WAX_RUN_FLOOR_SPAN = 120.0
/// On a canvas tilted upright, the share of its thickness fully runny molten wax moves one pixel downhill per pass, before `WAX_FLUX`.
public let WAX_TILT_PULL = 1.0
/// Wax at least this thick (height levels) hides what it ran onto; thinner wax is a translucent glaze.
public let WAX_COVER_HEIGHT = 24.0
/// On a tilted canvas, the width (px, across the slope) of the band each possible drip is seeded in (`waxDripLane`).
public let WAX_DRIP_SPACING = 44.0
/// How thick (height levels) the head of a drip of the runniest wax must be to move on one pixel on an upright canvas; stiffer wax and gentler tilts need more (`waxDripBead`).
public let WAX_DRIP_BEAD = 40.0
/// On a canvas tilted upright, the chance a full head of fully molten, fully runny wax moves on one pixel in a pass; it scales with the wax's flow and the tilt, over the lane's `stick`.
public let WAX_DRIP_SPEED = 1.0
/// On a canvas tilted upright, the share of its wax above the trail that fully runny molten wax in a drip passes one pixel downhill per pass (an upwind step, stable up to 1).
public let WAX_DRIP_FLOW = 0.7
/// What a moving drip leaves in each pixel it passes (height levels), and the film tilted molten wax keeps instead of draining away: thick enough to hide the paper.
public let WAX_DRIP_TRAIL = WAX_COVER_HEIGHT

/// The thinnest wax (height levels) molten wax with this flow byte runs out to (`waxRunFloor` in `wax.ts`).
public func waxRunFloor(_ flowByte: Double) -> Double {
    let s = 1 - flowByte / 255
    return WAX_RUN_FLOOR_MIN + WAX_RUN_FLOOR_SPAN * s * s
}

/// The downhill pull of a tilted canvas on molten wax: a vector of length sin(angle), pointing downhill (as `tiltAccel`).
public func waxTilt(_ tilt: WetTilt?) -> (x: Double, y: Double)? {
    guard let tilt, tilt.angle > 0 else { return nil }
    let g = JS.sin((tilt.angle * Double.pi) / 180)
    let dir = (tilt.direction * Double.pi) / 180
    return (0 - g * JS.sin(dir), g * JS.cos(dir))
}

/// A deterministic hash of a whole number (as a 32-bit integer) and a salt to 0..1 (`waxDripHash` in `wax.ts`).
public func waxDripHash(_ k: Int, _ salt: Int) -> Double {
    var h = (UInt32(truncatingIfNeeded: k) &* 0x9e37_79b1) ^ (UInt32(truncatingIfNeeded: salt) &* 0x85eb_ca6b)
    h ^= h >> 16
    h = h &* 0x7feb_352d
    h ^= h >> 15
    h = h &* 0x846c_a68b
    h ^= h >> 16
    return Double(h) / 4_294_967_296
}

/// A document pixel's place in the drip lanes (`waxDripLane`).
public struct WaxDripLane: Equatable {
    /// How far the pixel's centre is from its lane's centre line, as a share of the lane's half-width (0 on the line, 1 at its edge).
    public var d: Double
    /// How hard the lane holds its wax back (0.7..1.6): a drip there needs this much more head to start and runs this much slower.
    public var stick: Double
}

/**
 * Where drips can form on a canvas tilted by `tilt` (`waxTilt`): narrow lanes running straight
 * downhill, one seeded per `WAX_DRIP_SPACING` band across the slope (a fifth of the bands have
 * none), 5 to 9 px wide. Returns a document pixel's place in its lane, or nil outside every lane.
 */
public func waxDripLane(_ tilt: (x: Double, y: Double), _ x: Int, _ y: Int) -> WaxDripLane? {
    let g = JS.sqrt(tilt.x * tilt.x + tilt.y * tilt.y)
    if !(g > 0) { return nil }
    // Across the slope: perpendicular to downhill.
    let vx = -tilt.y / g
    let vy = tilt.x / g
    let s = (Double(x) + 0.5) * (Swift.abs(vx) < 1e-9 ? 0 : vx) + (Double(y) + 0.5) * (Swift.abs(vy) < 1e-9 ? 0 : vy)
    let k0 = Int(JS.floor(s / WAX_DRIP_SPACING))
    var best: WaxDripLane? = nil
    for k in (k0 - 1)...(k0 + 1) {
        if waxDripHash(k, 3) < 0.2 { continue }
        let c = (Double(k) + 0.2 + 0.6 * waxDripHash(k, 1)) * WAX_DRIP_SPACING
        let hw = 2.5 + 2 * waxDripHash(k, 2)
        let d = Swift.abs(s - c) / hw
        if d <= 1 && (best == nil || d < best!.d) { best = WaxDripLane(d: d, stick: 0.7 + 0.9 * waxDripHash(k, 4)) }
    }
    return best
}

/// How thick (height levels) molten wax with this flow byte must be to move on one pixel as the head of a drip (`waxDripBead` in `wax.ts`).
public func waxDripBead(_ flowByte: Double, _ down: Double, _ lane: WaxDripLane) -> Double {
    ((WAX_DRIP_BEAD + waxRunFloor(flowByte)) * lane.stick * (1 + 0.5 * lane.d)) / down
}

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
    /// The layer's colour with molten colours blended and the wax that ran out laid on.
    public var color: TiledSurface
    /// The thick channels with molten relief levelled, fused wax glossier and the wax that ran out recorded.
    public var thick: ThickChannels
    /// Document-space bounds of the pixels that melted or that the wax ran onto.
    public var bounds: RasterRect
    /// How many pixels melted (any amount).
    public var pixels: Int
    /// How many pixels with no wax the molten wax ran onto.
    public var ran: Int
}

/// Right, down, left, up.
private let WAX_DX = [1, 0, -1, 0]
private let WAX_DY = [0, 1, 0, -1]

/**
 * Melts the wax where `field` is past each pixel's melt point and lets it flow for `passes`
 * relaxation passes (1..`MAX_WAX_PASSES`): molten wax levels and blends with molten neighbours and
 * runs out onto neighbouring pixels with no wax, at most one pixel per pass, within the document.
 * `tilt` is the canvas's downhill pull (`waxTilt`); `keepAlpha` keeps it off bare paper (a
 * transparency lock). Returns nil when nothing melted.
 */
public func meltWax(_ color: TiledSurface, _ ch: ThickChannels, _ offset: LayerOffset, _ field: HeatField, passes: Double = 1, tilt: (x: Double, y: Double)? = nil, keepAlpha: Bool = false) -> WaxMelt? {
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
    // Room for the wax to run out, one pixel per pass, but not off the document (in layer space).
    let dx0 = -offset.x
    let dy0 = -offset.y
    let dx1 = field.width - offset.x - 1
    let dy1 = field.height - offset.y - 1
    let rx0 = Swift.max(x0 - n, Swift.min(x0, dx0))
    let ry0 = Swift.max(y0 - n, Swift.min(y0, dy0))
    let rx1 = Swift.min(x1 + n, Swift.max(x1, dx1))
    let ry1 = Swift.min(y1 + n, Swift.max(y1, dy1))
    let rect = RasterRect(x: rx0, y: ry0, width: rx1 - rx0 + 1, height: ry1 - ry0 + 1)
    let w = rect.width
    let h = rect.height
    let W = readRegion(wax, rect)
    let Hb = readRegion(ch.height, rect)
    let M = readRegion(ch.material, rect)
    let Cb = readRegion(color, rect)
    let size = w * h
    func temperature(_ p: Int) -> Double {
        sampleHeatAt(field, Double(rect.x + p % w + offset.x) + 0.5, Double(rect.y + p / w + offset.y) + 0.5)
    }
    // Per pixel: whether it is wax, its molten share and the flow and blend it brings, and its settings bytes.
    var isWax = [Bool](repeating: false, count: size)
    var f = [Double](repeating: 0, count: size)
    var flow = [Double](repeating: 0, count: size)
    var blend = [Double](repeating: 0, count: size)
    var S = [Double](repeating: 0, count: size * 3)
    // How much of each pixel is wax (the amount byte, 0..1) and how molten it is (0..1).
    var A = [Double](repeating: 0, count: size)
    var melt = [Double](repeating: 0, count: size)
    var pixels = 0
    for p in 0..<size {
        let i = p * 4
        if W[i] == 0 { continue }
        isWax[p] = true
        S[p * 3] = Double(W[i + 1])
        S[p * 3 + 1] = Double(W[i + 2])
        S[p * 3 + 2] = Double(W[i + 3])
        A[p] = Double(W[i]) / 255
        let m = Swift.max(0, Swift.min(1, (temperature(p) - waxMeltOf(Double(W[i + 1]))) / WAX_RAMP))
        if m <= 0 { continue }
        melt[p] = m
        f[p] = m * A[p]
        flow[p] = f[p] * (Double(W[i + 2]) / 255)
        blend[p] = f[p] * (Double(W[i + 3]) / 255)
        pixels += 1
    }
    // Wax thickness over a base (what was there before wax ran onto it; 0 under laid wax), and premultiplied colour.
    var T = [Double](repeating: 0, count: size)
    var B = [Double](repeating: 0, count: size)
    var P = [Double](repeating: 0, count: size * 4)
    for p in 0..<size {
        if isWax[p] { T[p] = Double(Hb[p]) } else { B[p] = Double(Hb[p]) }
        let a = Double(Cb[p * 4 + 3])
        P[p * 4 + 3] = a
        for j in 0..<3 { P[p * 4 + j] = (Double(Cb[p * 4 + j]) * a) / 255 }
    }
    // Pixels the wax may run onto: inside the document, and with paint on them when transparency is kept.
    var open = [Bool](repeating: false, count: size)
    for p in 0..<size {
        if isWax[p] { continue }
        let lx = rect.x + p % w
        let ly = rect.y + p / w
        if lx < dx0 || ly < dy0 || lx > dx1 || ly > dy1 { continue }
        if keepAlpha && Cb[p * 4 + 3] == 0 { continue }
        open[p] = true
    }
    var ran = [Bool](repeating: false, count: size)
    var ranCount = 0
    let gx = tilt.map { $0.x * WAX_TILT_PULL } ?? 0
    let gy = tilt.map { $0.y * WAX_TILT_PULL } ?? 0
    let tilted = gx != 0 || gy != 0
    // On a tilted canvas: each pixel's place in the drip lanes (`waxDripLane`; nil outside them).
    var lane = [WaxDripLane?]()
    if tilted, let tilt {
        lane.reserveCapacity(size)
        for p in 0..<size { lane.append(waxDripLane(tilt, rect.x + p % w + offset.x, rect.y + p / w + offset.y)) }
    }
    // The film tilted molten wax keeps as the rest runs downhill: its run floor, or in a drip lane the trail a drip leaves.
    func hold(_ p: Int) -> Double {
        tilted && lane[p] != nil ? JS.max(WAX_DRIP_TRAIL, waxRunFloor(S[p * 3 + 1])) : waxRunFloor(S[p * 3 + 1])
    }
    var dT = [Double](repeating: 0, count: size)
    var dP = [Double](repeating: 0, count: size * 4)
    // On a tilted canvas the wax that moves carries its colour (premultiplied colour × thickness) and its amount with it.
    var dQ = [Double](repeating: 0, count: tilted ? size * 4 : 0)
    var dA = [Double](repeating: 0, count: tilted ? size : 0)
    // What runs onto a pixel with no wax this pass: volume, and volume-weighted settings and colour.
    var gain = [Double](repeating: 0, count: size)
    var gainS = [Double](repeating: 0, count: size * 3)
    var gainP = [Double](repeating: 0, count: size * 4)
    for pass in 0..<n {
        for k in 0..<size { dT[k] = 0; gain[k] = 0 }
        for k in 0..<(size * 4) { dP[k] = 0; gainP[k] = 0 }
        for k in 0..<(size * 3) { gainS[k] = 0 }
        for k in 0..<dQ.count { dQ[k] = 0 }
        for k in 0..<dA.count { dA[k] = 0 }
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
                        // Into p from q: the surface difference, plus the wax the tilt carries downhill, all but the film that clings (`hold`).
                        let g = k == 0 ? gx : gy
                        var t = kh * (B[q] + T[q] - B[p] - T[p] - (g < 0 ? g * JS.max(0, T[q] - hold(q)) : g * JS.max(0, T[p] - hold(p))))
                        // No more than a pixel's share of its own wax leaves it, nor of the room under 255 arrives.
                        if t > 0 { t = JS.min(JS.min(t, WAX_FLUX * T[q]), WAX_FLUX * (255 - B[p] - T[p])) }
                        else { t = JS.max(JS.max(t, -WAX_FLUX * T[p]), -WAX_FLUX * (255 - B[q] - T[q])) }
                        dT[p] += t
                        dT[q] -= t
                        if tilted && t != 0 {
                            let src = t > 0 ? q : p
                            dA[p] += t * A[src]
                            dA[q] -= t * A[src]
                            for j in 0..<4 {
                                dQ[p * 4 + j] += t * P[src * 4 + j]
                                dQ[q * 4 + j] -= t * P[src * 4 + j]
                            }
                        }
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
                // Running out onto the neighbours with no wax, while it is thicker than its floor.
                let spare = T[p] - waxRunFloor(S[p * 3 + 1])
                if spare <= 0 || flow[p] <= 0 { continue }
                for k in 0..<4 {
                    let nx = x + WAX_DX[k]
                    let ny = y + WAX_DY[k]
                    if nx < 0 || ny < 0 || nx >= w || ny >= h { continue }
                    let q = ny * w + nx
                    if !open[q] || isWax[q] { continue }
                    // On a tilted canvas the downhill edge holds, but for the drips, and a drip does not spread out of its lane.
                    let down = Double(WAX_DX[k]) * gx + Double(WAX_DY[k]) * gy
                    if tilted && (down > 0 || (lane[p] != nil && lane[q] == nil)) { continue }
                    // Downhill on its own relief, less what the tilt holds back uphill.
                    let drive = B[p] + T[p] - B[q] - T[q] + down * T[p]
                    if drive <= 0 { continue }
                    let t = JS.min(JS.min(WAX_FLUX * flow[p] * drive, WAX_FLUX * spare), WAX_FLUX * (255 - B[q]))
                    if t <= 0 { continue }
                    dT[p] -= t
                    dT[q] += t
                    if tilted {
                        dA[p] -= t * A[p]
                        for j in 0..<4 { dQ[p * 4 + j] -= t * P[p * 4 + j] }
                    }
                    gain[q] += t
                    for j in 0..<3 { gainS[q * 3 + j] += S[p * 3 + j] * t }
                    for j in 0..<4 { gainP[q * 4 + j] += P[p * 4 + j] * t }
                }
            }
        }
        for p in 0..<size {
            let t0 = T[p]
            T[p] += dT[p]
            // The colour the moving wax carried, mixed by volume (tilted canvas only).
            if tilted && T[p] > 1e-9 {
                for j in 0..<4 { P[p * 4 + j] = JS.max(0, (P[p * 4 + j] * t0 + dQ[p * 4 + j]) / T[p]) }
                if melt[p] > 0 {
                    A[p] = JS.max(0, JS.min(1, (A[p] * t0 + dA[p]) / T[p]))
                    f[p] = melt[p] * A[p]
                    flow[p] = f[p] * (S[p * 3 + 1] / 255)
                    blend[p] = f[p] * (S[p * 3 + 2] / 255)
                }
            }
            for j in 0..<4 { P[p * 4 + j] += dP[p * 4 + j] }
        }
        if tilted {
            // Down a drip: molten wax in a lane flows on downhill to the molten wax below it in the lane, upwind.
            for k in 0..<size { dT[k] = 0; dA[k] = 0 }
            for k in 0..<(size * 4) { dQ[k] = 0 }
            var total = 0.0
            for k in 0..<4 { total += JS.max(0, Double(WAX_DX[k]) * gx + Double(WAX_DY[k]) * gy) }
            for p in 0..<size {
                guard f[p] > 0, let lp = lane[p] else { continue }
                let spare = T[p] - hold(p)
                if spare <= 0 { continue }
                let x = p % w
                let y = p / w
                for k in 0..<4 {
                    let down = Double(WAX_DX[k]) * gx + Double(WAX_DY[k]) * gy
                    if down <= 0 { continue }
                    let nx = x + WAX_DX[k]
                    let ny = y + WAX_DY[k]
                    if nx < 0 || ny < 0 || nx >= w || ny >= h { continue }
                    let q = ny * w + nx
                    if f[q] <= 0 || lane[q] == nil { continue }
                    // Stiff wax runs much slower (by its flow squared), a sticky lane slower; at most half the room under 255 arrives.
                    let runny = S[p * 3 + 1] / 255
                    let t = JS.min(JS.min((WAX_DRIP_FLOW * Swift.min(flow[p], flow[q]) * runny * down * spare) / (lp.stick * JS.max(1, total)), (WAX_DRIP_FLOW * spare * down) / total), 0.5 * (255 - B[q] - T[q]))
                    if t <= 0 { continue }
                    dT[p] -= t
                    dT[q] += t
                    dA[p] -= t * A[p]
                    dA[q] += t * A[p]
                    for j in 0..<4 {
                        dQ[p * 4 + j] -= t * P[p * 4 + j]
                        dQ[q * 4 + j] += t * P[p * 4 + j]
                    }
                }
            }
            for p in 0..<size {
                if dT[p] == 0 { continue }
                let t0 = T[p]
                T[p] += dT[p]
                if T[p] <= 1e-9 { continue }
                for j in 0..<4 { P[p * 4 + j] = JS.max(0, (P[p * 4 + j] * t0 + dQ[p * 4 + j]) / T[p]) }
                A[p] = JS.max(0, JS.min(1, (A[p] * t0 + dA[p]) / T[p]))
                f[p] = melt[p] * A[p]
                flow[p] = f[p] * (S[p * 3 + 1] / 255)
                blend[p] = f[p] * (S[p * 3 + 2] / 255)
            }
            // Drips: molten wax at the downhill edge whose head is full enough moves on one pixel down its lane as a bead.
            for p in 0..<size {
                if f[p] <= 0 || flow[p] <= 0 { continue }
                let x = p % w
                let y = p / w
                var sum = 0.0
                var ways = 0
                for k in 0..<4 {
                    let down = Double(WAX_DX[k]) * gx + Double(WAX_DY[k]) * gy
                    if down <= 0 { continue }
                    let nx = x + WAX_DX[k]
                    let ny = y + WAX_DY[k]
                    if nx < 0 || ny < 0 || nx >= w || ny >= h { continue }
                    let q = ny * w + nx
                    guard open[q], !isWax[q], let lq = lane[q] else { continue }
                    if T[p] < waxDripBead(S[p * 3 + 1], down, lq) { continue }
                    // Whether it moves on this pass: by a seeded chance, faster the runnier, hotter and steeper.
                    let qx = UInt32(truncatingIfNeeded: rect.x + nx + offset.x)
                    let qy = UInt32(truncatingIfNeeded: rect.y + ny + offset.y)
                    let key = (qx &* 73_856_093) ^ (qy &* 19_349_663) ^ (UInt32(truncatingIfNeeded: pass) &* 83_492_791)
                    if waxDripHash(Int(Int32(bitPattern: key)), 6) >= (WAX_DRIP_SPEED * flow[p] * (S[p * 3 + 1] / 255) * down) / lq.stick { continue }
                    sum += down
                    ways |= 1 << k
                }
                if ways == 0 { continue }
                let bead = T[p] - hold(p)
                for k in 0..<4 {
                    if ways & (1 << k) == 0 { continue }
                    let q = (y + WAX_DY[k]) * w + x + WAX_DX[k]
                    let t = JS.min((bead * (Double(WAX_DX[k]) * gx + Double(WAX_DY[k]) * gy)) / sum, 255 - B[q] - gain[q])
                    if t <= 0 { continue }
                    T[p] -= t
                    T[q] += t
                    gain[q] += t
                    for j in 0..<3 { gainS[q * 3 + j] += S[p * 3 + j] * t }
                    for j in 0..<4 { gainP[q * 4 + j] += P[p * 4 + j] * t }
                }
            }
        }
        // Pixels the wax ran onto are wax now: its settings and colour, molten if they are hot enough.
        for p in 0..<size {
            let g = gain[p]
            if g <= 0 { continue }
            isWax[p] = true
            ran[p] = true
            ranCount += 1
            for j in 0..<3 { S[p * 3 + j] = gainS[p * 3 + j] / g }
            for j in 0..<4 { P[p * 4 + j] = gainP[p * 4 + j] / g }
            A[p] = 1
            let m = Swift.max(0, Swift.min(1, (temperature(p) - waxMeltOf(S[p * 3])) / WAX_RAMP))
            if m <= 0 { continue }
            melt[p] = m
            f[p] = m
            flow[p] = m * (S[p * 3 + 1] / 255)
            blend[p] = m * (S[p * 3 + 2] / 255)
        }
    }
    var Ho = Hb
    var Mo = M
    var Co = Cb
    var Wo = W
    var bx0 = Int.max, by0 = Int.max, bx1 = Int.min, by1 = Int.min
    for p in 0..<size {
        if f[p] <= 0 && !ran[p] { continue }
        let x = p % w
        let y = p / w
        if x < bx0 { bx0 = x }
        if y < by0 { by0 = y }
        if x > bx1 { bx1 = x }
        if y > by1 { by1 = y }
        Ho[p] = JS.u8c(JS.round(B[p] + T[p]))
        let i = p * 4
        if ran[p] {
            // Thin wax is a translucent glaze over what it ran onto; thick wax hides it.
            let cover = Swift.min(1, T[p] / WAX_COVER_HEIGHT)
            let keep = 1 - (cover * P[i + 3]) / 255
            for j in 0..<4 {
                let under = j == 3 ? Double(Cb[i + 3]) : (Double(Cb[i + j]) * Double(Cb[i + 3])) / 255
                P[i + j] = P[i + j] * cover + under * keep
            }
            Wo[i] = 255
            for j in 0..<3 { Wo[i + 1 + j] = JS.u8c(JS.round(S[p * 3 + j])) }
        } else if tilted {
            Wo[i] = JS.u8c(JS.max(1, JS.round(A[p] * 255)))
        }
        let a = P[i + 3]
        let ar = JS.u8c(JS.round(a))
        Co[i + 3] = ar
        for j in 0..<3 { Co[i + j] = ar > 0 ? JS.u8c(JS.round((P[i + j] * 255) / a)) : 0 }
        // Fused wax ends glossier; wax with no material yet starts at the satin default.
        let gloss = Mo[i + 3] == 0 ? 77.0 : Double(Mo[i])
        Mo[i] = JS.u8c(JS.round(gloss + (WAX_FUSED_GLOSS - gloss) * WAX_GLOSS_RATE * f[p]))
        if Mo[i + 3] == 0 { Mo[i + 3] = 255 }
    }
    var thick = ch
    thick.height = writeRegion(ch.height, rect, Ho)
    thick.material = writeRegion(ch.material, rect, Mo)
    if ranCount > 0 || tilted { thick.wax = writeRegion(wax, rect, Wo) }
    return WaxMelt(
        color: writeRegion(color, rect, Co),
        thick: thick,
        bounds: RasterRect(x: rect.x + bx0 + offset.x, y: rect.y + by0 + offset.y, width: bx1 - bx0 + 1, height: by1 - by0 + 1),
        pixels: pixels,
        ran: ranCount
    )
}
