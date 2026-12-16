import Foundation
import PixerateCore
import PixerateRaster

/**
 * Optical refraction backdrop (`paint-editor/refraction.ts`): full-canvas RGBA snapshot of
 * visible paper and underlying paint used to trace Snell refraction and 6-band chromatic
 * dispersion for `prism-paint` and `crystal-lens`.
 */

public final class RefractionBackdrop: @unchecked Sendable {
    public let width: Int
    public let height: Int
    public let rgba: [UInt8]

    init(width: Int, height: Int, rgba: [UInt8]) {
        self.width = width
        self.height = height
        self.rgba = rgba
    }
}

public struct RefractionLayerInput: Sendable {
    public var visible: Bool
    public var opacity: Double
    public var surface: TiledSurface
    public var offset: LayerOffset
    public var refraction: TiledSurface?

    public init(visible: Bool, opacity: Double, surface: TiledSurface, offset: LayerOffset, refraction: TiledSurface? = nil) {
        self.visible = visible
        self.opacity = opacity
        self.surface = surface
        self.offset = offset
        self.refraction = refraction
    }
}

public func buildRefractionBackdrop(
    _ width: Int,
    _ height: Int,
    _ paperRgb: (Int, Int, Int),
    _ layers: [RefractionLayerInput]
) -> RefractionBackdrop {
    let cw = Swift.max(1, width)
    let ch = Swift.max(1, height)
    var rgba = [UInt8](repeating: 0, count: cw * ch * 4)
    let active = layers.filter { $0.visible && $0.opacity > 0 && !$0.surface.tiles.isEmpty }
    let pr = Double(paperRgb.0)
    let pg = Double(paperRgb.1)
    let pb = Double(paperRgb.2)
    // Composite one band of rows at a time, reading each layer's band in one `readRegion` (as
    // `refraction.ts`): the same per-pixel arithmetic, in the same layer order.
    let bandRows = Swift.min(ch, 256)
    var r = [Double](repeating: 0, count: cw * bandRows)
    var g = [Double](repeating: 0, count: cw * bandRows)
    var b = [Double](repeating: 0, count: cw * bandRows)
    var y0 = 0
    while y0 < ch {
        let rows = Swift.min(bandRows, ch - y0)
        let n = cw * rows
        for p in 0..<n {
            r[p] = pr
            g[p] = pg
            b[p] = pb
        }
        for l in active {
            let band = readRegion(l.surface, RasterRect(x: -l.offset.x, y: y0 - l.offset.y, width: cw, height: rows))
            band.withUnsafeBufferPointer { px in
                var q = 0
                for p in 0..<n {
                    defer { q += 4 }
                    let aByte = px[q + 3]
                    if aByte == 0 { continue }
                    let a = (Double(aByte) / 255.0) * l.opacity
                    let inv = 1.0 - a
                    r[p] = r[p] * inv + Double(px[q]) * a
                    g[p] = g[p] * inv + Double(px[q + 1]) * a
                    b[p] = b[p] * inv + Double(px[q + 2]) * a
                }
            }
        }
        var o = y0 * cw * 4
        for p in 0..<n {
            rgba[o] = JS.u8c(JS.round(r[p]))
            rgba[o + 1] = JS.u8c(JS.round(g[p]))
            rgba[o + 2] = JS.u8c(JS.round(b[p]))
            rgba[o + 3] = 255
            o += 4
        }
        y0 += rows
    }
    return RefractionBackdrop(width: cw, height: ch, rgba: rgba)
}

public func studioRefractionBackdrop(_ width: Int, _ height: Int, _ paperRgb: (Int, Int, Int)) -> RefractionBackdrop {
    let cw = Swift.max(1, width)
    let ch = Swift.max(1, height)
    var rgba = [UInt8](repeating: 0, count: cw * ch * 4)
    let pr = UInt8(Swift.max(0, Swift.min(255, paperRgb.0)))
    let pg = UInt8(Swift.max(0, Swift.min(255, paperRgb.1)))
    let pb = UInt8(Swift.max(0, Swift.min(255, paperRgb.2)))
    var p = 0
    for y in 0..<ch {
        for x in 0..<cw {
            let band = Int(JS.floor((Double(x) + Double(y) * 0.65) / 14.0)) % 4
            var r = pr
            var g = pg
            var b = pb
            if band == 0 { r = 212; g = 60; b = 78 }
            else if band == 1 { r = 28; g = 34; b = 48 }
            else if band == 2 { r = 34; g = 148; b = 212 }
            if x % 12 < 2 || y % 12 < 2 {
                r = band == 1 ? 236 : 24
                g = band == 1 ? 236 : 28
                b = band == 1 ? 232 : 38
            }
            rgba[p] = r
            rgba[p + 1] = g
            rgba[p + 2] = b
            rgba[p + 3] = 255
            p += 4
        }
    }
    return RefractionBackdrop(width: cw, height: ch, rgba: rgba)
}

public func sampleRefractionBackdrop(_ backdrop: RefractionBackdrop, _ x: Double, _ y: Double) -> (Double, Double, Double) {
    let maxX = Swift.max(0.0, Double(backdrop.width) - 1.001)
    let maxY = Swift.max(0.0, Double(backdrop.height) - 1.001)
    let cx = Swift.max(0.0, Swift.min(maxX, x))
    let cy = Swift.max(0.0, Swift.min(maxY, y))
    let x0 = Int(JS.floor(cx))
    let y0 = Int(JS.floor(cy))
    let x1 = Swift.min(backdrop.width - 1, x0 + 1)
    let y1 = Swift.min(backdrop.height - 1, y0 + 1)
    let fx = cx - Double(x0)
    let fy = cy - Double(y0)
    let w00 = (1.0 - fx) * (1.0 - fy)
    let w10 = fx * (1.0 - fy)
    let w01 = (1.0 - fx) * fy
    let w11 = fx * fy
    let i00 = (y0 * backdrop.width + x0) * 4
    let i10 = (y0 * backdrop.width + x1) * 4
    let i01 = (y1 * backdrop.width + x0) * 4
    let i11 = (y1 * backdrop.width + x1) * 4
    let d = backdrop.rgba
    let r = SRGB_TO_LINEAR[Int(d[i00])] * w00 + SRGB_TO_LINEAR[Int(d[i10])] * w10 + SRGB_TO_LINEAR[Int(d[i01])] * w01 + SRGB_TO_LINEAR[Int(d[i11])] * w11
    let g = SRGB_TO_LINEAR[Int(d[i00 + 1])] * w00 + SRGB_TO_LINEAR[Int(d[i10 + 1])] * w10 + SRGB_TO_LINEAR[Int(d[i01 + 1])] * w01 + SRGB_TO_LINEAR[Int(d[i11 + 1])] * w11
    let b = SRGB_TO_LINEAR[Int(d[i00 + 2])] * w00 + SRGB_TO_LINEAR[Int(d[i10 + 2])] * w10 + SRGB_TO_LINEAR[Int(d[i01 + 2])] * w01 + SRGB_TO_LINEAR[Int(d[i11 + 2])] * w11
    return (r, g, b)
}
