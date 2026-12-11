import Foundation
import PixerateCore
import PixerateRaster

/**
 * Flocked velvet (`paint-editor/flock.ts`, #1083): a matte pile of tiny fibres that lies the way each
 * stroke went, lit by the lighting pass with the view tilt. Face-on it reads deep and matte; as the
 * light or the view tilts a soft sheen sweeps across it, and pile laid in different directions
 * catches the light differently (lighter seen along the pile, darker against it).
 *
 * The flock channel (`ThickChannels.flock`, 4 channels) holds, per layer pixel:
 * - R: how much flock covers it (0..255),
 * - G, B: the pile direction in the layer, x and y (0..255 → -1..1, y down),
 * - A: the pile length (high 4 bits) and sheen (low 4 bits). Packed, so a new stroke replaces them
 *   where it covers at least half the pixel; they are never averaged.
 *
 * It is laid with the film channel (`FilmBuffer`, which lays glitter), so every engine that lays
 * glitter but vortex lays flock, and it is saved, moved, warped and erased with the layer.
 */

/// Size of the patches (px) in which crushed velvet's pile direction varies smoothly.
public let FLOCK_CRUSH_CELL = 9.0
/// How far crushed velvet's pile turns at most (radians), at `crush` 1.
public let FLOCK_CRUSH_TURN = Double.pi * 0.8

/// An empty flock channel.
public func emptyFlock() -> TiledSurface { emptySurface(4, 0) }

/// The packed A byte for a brush's flock: pile length in the high 4 bits, sheen in the low 4.
public func flockPileByte(_ f: FlockSettings) -> UInt8 {
    UInt8((Int(JS.round(f.pile * 15)) << 4) | Int(JS.round(f.sheen * 15)))
}

/**
 * The pile direction (a unit vector in the layer, y down) a dab travelling at `direction` (radians
 * counter-clockwise with y up, as dabs give it) lays at layer pixel `(lx, ly)`, turned in patches by
 * `crush` (0..1).
 */
public func flockDirection(_ direction: Double, _ crush: Double, _ lx: Int, _ ly: Int) -> (Double, Double) {
    var a = direction
    if crush > 0 { a += crush * FLOCK_CRUSH_TURN * (crushNoise(lx, ly) * 2 - 1) }
    return (JS.cos(a), -JS.sin(a))
}

/// Smooth value noise (0..1) over `FLOCK_CRUSH_CELL` cells: hashed corners blended with smoothstep.
public func crushNoise(_ lx: Int, _ ly: Int) -> Double {
    let u = (Double(lx) + 0.5) / FLOCK_CRUSH_CELL
    let v = (Double(ly) + 0.5) / FLOCK_CRUSH_CELL
    let fcx = JS.floor(u)
    let fcy = JS.floor(v)
    let cx = Int(fcx)
    let cy = Int(fcy)
    let fx = u - fcx
    let fy = v - fcy
    let sx = fx * fx * (3 - 2 * fx)
    let sy = fy * fy * (3 - 2 * fy)
    let h00 = PixerateRandom.hash2(cx, cy, 0xF10C)
    let h10 = PixerateRandom.hash2(cx + 1, cy, 0xF10C)
    let h01 = PixerateRandom.hash2(cx, cy + 1, 0xF10C)
    let h11 = PixerateRandom.hash2(cx + 1, cy + 1, 0xF10C)
    let top = h00 + (h10 - h00) * sx
    let bottom = h01 + (h11 - h01) * sx
    return top + (bottom - top) * sy
}

/**
 * Lays flock with coverage `c` (0..1) into the 4-channel tile `t` at byte index `i`: the amount rises
 * toward full, the direction turns toward `(dx, dy)` by this stroke's share of the result, and the
 * packed pile byte is replaced where this stroke's share is at least half.
 */
func layFlockPixel(_ t: inout [UInt8], _ i: Int, _ c: Double, _ dx: Double, _ dy: Double, _ pileByte: UInt8) {
    let prev = Double(t[i]) / 255
    let next = prev + c * (1 - prev)
    let w = next > 0 ? c / next : 1
    var x = dx
    var y = dy
    if prev > 0 {
        x = (Double(t[i + 1]) / 127.5 - 1) * (1 - w) + dx * w
        y = (Double(t[i + 2]) / 127.5 - 1) * (1 - w) + dy * w
        let l = JS.hypot(x, y)
        if l < 1e-6 {
            x = dx
            y = dy
        } else {
            x /= l
            y /= l
        }
    }
    t[i] = JS.u8c(JS.round(next * 255))
    t[i + 1] = JS.u8c(JS.round((x * 0.5 + 0.5) * 255))
    t[i + 2] = JS.u8c(JS.round((y * 0.5 + 0.5) * 255))
    if prev <= 0 || w >= 0.5 { t[i + 3] = pileByte }
}

/// Takes flock away with coverage `c` (0..1) at byte index `i` of `t`.
func eraseFlockPixel(_ t: inout [UInt8], _ i: Int, _ c: Double) {
    let a = JS.round(Double(t[i]) * (1 - c))
    if a <= 0 {
        t[i] = 0
        t[i + 1] = 0
        t[i + 2] = 0
        t[i + 3] = 0
    } else {
        t[i] = JS.u8c(a)
    }
}

/**
 * The velvet look of flock byte data `fl` at index `i` (layer pixel `(px, py)` for the grain), on a
 * surface with normal `n`, seen along `v` with half vector `h` (unit vectors). Returns the factor the
 * paint's colour takes (`tone`, its matte depth, along/against the pile, and fuzz) and the sheen's
 * strength (0..~1) that adds a soft, paint-tinted highlight.
 */
func velvetShade(_ fl: [UInt8], _ i: Int, _ px: Int, _ py: Int, _ nx: Double, _ ny: Double, _ nz: Double, _ vx: Double, _ vy: Double, _ vz: Double, _ hx: Double, _ hy: Double, _ hz: Double) -> (tone: Double, sheen: Double) {
    var tx = Double(fl[i + 1]) / 127.5 - 1
    var ty = Double(fl[i + 2]) / 127.5 - 1
    let tl = JS.hypot(tx, ty)
    if tl > 1e-6 {
        tx /= tl
        ty /= tl
    } else {
        tx = 0
        ty = 0
    }
    let pile = Double(Int(fl[i + 3]) >> 4) / 15
    let sheenS = Double(Int(fl[i + 3]) & 15) / 15
    // The fibres lean from the surface normal toward the pile direction; longer pile lies flatter.
    let lean = 0.45 + 0.65 * pile
    let s = JS.sin(lean)
    let c = JS.cos(lean)
    var fx = tx * s + nx * c
    var fy = ty * s + ny * c
    var fz = nz * c
    let fl2 = JS.hypot(fx, fy, fz)
    fx /= fl2
    fy /= fl2
    fz /= fl2
    // A fibre shines where it lies across the half vector (a hair highlight), widest for long pile.
    let fh = fx * hx + fy * hy + fz * hz
    let across = Swift.max(0, 1 - fh * fh).squareRoot()
    let sheen = JS.pow(across, 4 + 26 * (1 - pile)) * sheenS
    // Seen against the pile (looking at the fibre tips) velvet is dark; along it, its sides are lit.
    let fv = fx * vx + fy * vy + fz * vz
    let fuzz = 1 + (PixerateRandom.hash2(px, py, 0xF1C) - 0.5) * (0.14 + 0.16 * pile)
    let tone = (0.5 + 0.55 * (1 - fv)) * fuzz
    return (tone, sheen)
}
