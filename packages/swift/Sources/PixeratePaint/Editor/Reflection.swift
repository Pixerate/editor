import Foundation
import PixerateCore
import PixerateRaster

/**
 * Environment reflection map (`paint-editor/reflection.ts`): 1/4-resolution studio + surrounding
 * canvas capture for reflective liquid-metal impasto paint.
 */

public final class ReflectionEnv: @unchecked Sendable {
    public let canvasW: Int
    public let canvasH: Int
    public let ew: Int
    public let eh: Int
    public let reach: Double
    public let sharp: [Float]
    public let blur: [Float]

    init(canvasW: Int, canvasH: Int, ew: Int, eh: Int, reach: Double, sharp: [Float], blur: [Float]) {
        self.canvasW = canvasW
        self.canvasH = canvasH
        self.ew = ew
        self.eh = eh
        self.reach = reach
        self.sharp = sharp
        self.blur = blur
    }
}

public struct ReflectionLayerInput: Sendable {
    public var visible: Bool
    public var opacity: Double
    public var surface: TiledSurface
    public var offset: LayerOffset
    public var reflection: TiledSurface?

    public init(visible: Bool, opacity: Double, surface: TiledSurface, offset: LayerOffset, reflection: TiledSurface? = nil) {
        self.visible = visible
        self.opacity = opacity
        self.surface = surface
        self.offset = offset
        self.reflection = reflection
    }
}

private func blurPass(_ src: [Float], _ ew: Int, _ eh: Int) -> [Float] {
    var tmp = [Float](repeating: 0, count: ew * eh * 3)
    for y in 0..<eh {
        let row = y * ew * 3
        for x in 0..<ew {
            let xm = x > 0 ? x - 1 : 0
            let xp = x + 1 < ew ? x + 1 : ew - 1
            let im = row + xm * 3
            let i0 = row + x * 3
            let ip = row + xp * 3
            for c in 0..<3 {
                tmp[i0 + c] = Float(0.25 * Double(src[im + c]) + 0.5 * Double(src[i0 + c]) + 0.25 * Double(src[ip + c]))
            }
        }
    }
    var out = [Float](repeating: 0, count: ew * eh * 3)
    for y in 0..<eh {
        let ym = (y > 0 ? y - 1 : 0) * ew * 3
        let y0 = y * ew * 3
        let yp = (y + 1 < eh ? y + 1 : eh - 1) * ew * 3
        for x in 0..<ew {
            let o = x * 3
            let i0 = y0 + o
            for c in 0..<3 {
                out[i0 + c] = Float(0.25 * Double(tmp[ym + o + c]) + 0.5 * Double(tmp[i0 + c]) + 0.25 * Double(tmp[yp + o + c]))
            }
        }
    }
    return out
}

private func finishEnv(_ canvasW: Int, _ canvasH: Int, _ ew: Int, _ eh: Int, _ raw: [Float]) -> ReflectionEnv {
    let reach = Swift.max(28.0, Swift.min(180.0, Double(Swift.max(canvasW, canvasH)) * 0.3))
    let sharp = blurPass(raw, ew, eh)
    let blur = blurPass(blurPass(blurPass(sharp, ew, eh), ew, eh), ew, eh)
    return ReflectionEnv(canvasW: canvasW, canvasH: canvasH, ew: ew, eh: eh, reach: reach, sharp: sharp, blur: blur)
}

private let REFLECTION_SUB_TAPS: [(Double, Double)] = [
    (0.25, 0.25),
    (0.75, 0.25),
    (0.25, 0.75),
    (0.75, 0.75),
]

public func buildReflectionEnv(
    _ width: Int,
    _ height: Int,
    _ paperRgb: (Int, Int, Int),
    _ layers: [ReflectionLayerInput]
) -> ReflectionEnv {
    let cw = Swift.max(1, width)
    let ch = Swift.max(1, height)
    let ew = Swift.max(8, Swift.min(96, Int(JS.ceil(Double(cw) / 4.0))))
    let eh = Swift.max(8, Swift.min(96, Int(JS.ceil(Double(ch) / 4.0))))
    let active = layers.filter { $0.visible && $0.opacity > 0 && !$0.surface.tiles.isEmpty }
    let pR = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.0))]
    let pG = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.1))]
    let pB = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.2))]
    var raw = [Float](repeating: 0, count: ew * eh * 3)

    for ey in 0..<eh {
        for ex in 0..<ew {
            var sR = 0.0
            var sG = 0.0
            var sB = 0.0
            for (sx, sy) in REFLECTION_SUB_TAPS {
                let px = Swift.min(cw - 1, Swift.max(0, Int(JS.floor(((Double(ex) + sx) * Double(cw)) / Double(ew)))))
                let py = Swift.min(ch - 1, Swift.max(0, Int(JS.floor(((Double(ey) + sy) * Double(ch)) / Double(eh)))))
                var r = pR
                var g = pG
                var b = pB
                for l in active {
                    let lx = px - l.offset.x
                    let ly = py - l.offset.y
                    if let refl = l.reflection, readPixel(refl, lx, ly)[0] > 127 { continue }
                    let pxRgba = readPixel(l.surface, lx, ly)
                    let aByte = pxRgba[3]
                    if aByte <= 0 { continue }
                    let alpha = (Double(aByte) / 255.0) * l.opacity
                    let inv = 1.0 - alpha
                    r = r * inv + SRGB_TO_LINEAR[pxRgba[0]] * alpha
                    g = g * inv + SRGB_TO_LINEAR[pxRgba[1]] * alpha
                    b = b * inv + SRGB_TO_LINEAR[pxRgba[2]] * alpha
                }
                sR += r
                sG += g
                sB += b
            }
            let o = (ey * ew + ex) * 3
            raw[o] = Float(sR * 0.25)
            raw[o + 1] = Float(sG * 0.25)
            raw[o + 2] = Float(sB * 0.25)
        }
    }
    return finishEnv(cw, ch, ew, eh, raw)
}

public func studioReflectionEnv(_ width: Int, _ height: Int, _ paperRgb: (Int, Int, Int)) -> ReflectionEnv {
    let cw = Swift.max(1, width)
    let ch = Swift.max(1, height)
    let ew = Swift.max(8, Swift.min(96, Int(JS.ceil(Double(cw) / 4.0))))
    let eh = Swift.max(8, Swift.min(96, Int(JS.ceil(Double(ch) / 4.0))))
    let pR = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.0))]
    let pG = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.1))]
    let pB = SRGB_TO_LINEAR[Swift.max(0, Swift.min(255, paperRgb.2))]
    var raw = [Float](repeating: 0, count: ew * eh * 3)

    for ey in 0..<eh {
        let v = (Double(ey) + 0.5) / Double(eh)
        let h = (v - 0.52) * 14.0
        let horizonDark = 1.0 - 0.72 * JS.exp(-(h * h))
        for ex in 0..<ew {
            let u = (Double(ex) + 0.5) / Double(ew)
            var sr: Double
            var sg: Double
            var sb: Double
            if v < 0.52 {
                let k = 1.0 - v / 0.52
                let sbArg = (u - 0.35) * 3.5
                let softbox = JS.exp(-(sbArg * sbArg)) * 0.45
                sr = 0.58 + 0.38 * k + softbox
                sg = 0.74 + 0.22 * k + softbox * 0.9
                sb = 0.92 + 0.08 * k + softbox * 0.7
            } else {
                let k = (v - 0.52) / 0.48
                sr = 0.32 + 0.36 * (1.0 - k) * (0.4 + 0.6 * u)
                sg = 0.22 + 0.22 * (1.0 - k)
                sb = 0.14 + 0.12 * k + 0.15 * (1.0 - u)
            }
            sr *= horizonDark
            sg *= horizonDark
            sb *= horizonDark
            let o = (ey * ew + ex) * 3
            raw[o] = Float(sr * 0.8 + pR * 0.2)
            raw[o + 1] = Float(sg * 0.8 + pG * 0.2)
            raw[o + 2] = Float(sb * 0.8 + pB * 0.2)
        }
    }
    return finishEnv(cw, ch, ew, eh, raw)
}

public func sampleReflectionEnv(
    _ env: ReflectionEnv,
    _ sx: Double,
    _ sy: Double,
    _ gloss: Double
) -> (Double, Double, Double) {
    let gx = Swift.max(0.0, Swift.min(Double(env.ew - 1), (sx / Double(env.canvasW)) * Double(env.ew) - 0.5))
    let gy = Swift.max(0.0, Swift.min(Double(env.eh - 1), (sy / Double(env.canvasH)) * Double(env.eh) - 0.5))
    let x0 = Int(JS.floor(gx))
    let y0 = Int(JS.floor(gy))
    let x1 = Swift.min(env.ew - 1, x0 + 1)
    let y1 = Swift.min(env.eh - 1, y0 + 1)
    let fx = gx - Double(x0)
    let fy = gy - Double(y0)
    let w00 = (1.0 - fx) * (1.0 - fy)
    let w10 = fx * (1.0 - fy)
    let w01 = (1.0 - fx) * fy
    let w11 = fx * fy
    let i00 = (y0 * env.ew + x0) * 3
    let i10 = (y0 * env.ew + x1) * 3
    let i01 = (y1 * env.ew + x0) * 3
    let i11 = (y1 * env.ew + x1) * 3
    let s = gloss * gloss
    @inline(__always) func sample(_ c: Int) -> Double {
        let sh = w00 * Double(env.sharp[i00 + c]) + w10 * Double(env.sharp[i10 + c]) + w01 * Double(env.sharp[i01 + c]) + w11 * Double(env.sharp[i11 + c])
        let bl = w00 * Double(env.blur[i00 + c]) + w10 * Double(env.blur[i10 + c]) + w01 * Double(env.blur[i01 + c]) + w11 * Double(env.blur[i11 + c])
        return bl + (sh - bl) * s
    }
    return (sample(0), sample(1), sample(2))
}
