import Foundation
import PixerateCore
import PixerateRaster

/**
 * Thick paint (impasto, `paint-editor/thick.ts`): a pixel layer can carry a **height** map (0..255)
 * and a **material** map (R gloss, G metallic, B rim, A opacity for clarity), lit at render time
 * from `PaintLighting`: a normal from the height's slope, diffuse light and a Blinn-Phong
 * highlight, tinted by the paint where it is metallic. The layer's own pixels stay the paint's
 * colour, so relighting never repaints anything.
 *
 * Impasto strokes (`ThickStrokeDriver`) lay colour through the shared pick-up / mix exchange and
 * raise the height: `brush` with bristle ridges, `tube` in domed blobs, `knife` scraping the relief
 * flat while it smears the paint, `roller` as a stippled band, `gloop` as a glossy round bead.
 */

/// A layer's thick-paint channels (layer space, like its pixels).
public struct ThickChannels {
    /// Height 0..255 per pixel (1 channel).
    public var height: TiledSurface
    /// Material per pixel (4 channels): R gloss, G metallic, B rim, A opacity (255 solid; 0 no material).
    public var material: TiledSurface
    /// Surface optics per pixel (4 channels): thin-film iridescence in R thickness (100..1000 nm), G IOR (1.2..2.0)
    /// and A film amount; glitter in B (`glitterByte`: bits 0-4 flake density, 5-6 flake size, 7 holographic; 0 none).
    public var film: TiledSurface
    /// Unpuffed puff paint per pixel (4 channels: R charge, G expansion, B threshold, A foam; see `Puff.swift`), when any.
    public var puff: TiledSurface?
    /// Unpuffed puff style mask per pixel (1 channel: 0..127 porous, 128..255 marshmallow), when any.
    public var puffStyle: TiledSurface?
    /// Encaustic wax per pixel (4 channels: R amount, G melt point, B flow, A blend; see `Wax.swift`), when any.
    public var wax: TiledSurface?
    /// Flocked velvet per pixel (4 channels: R amount, G/B pile direction x/y, A pile length and sheen; see `Flock.swift`), when any.
    public var flock: TiledSurface?
    /// Liquid-metal environment reflection strength per pixel (1 channel: 0 none .. 255 mirror), when any.
    public var reflection: TiledSurface?
    /// Sculptural heavy-body depth per pixel (1 channel: 0 classic relief .. 255 heavy cast shadows, cavity AO and wet gloss), when any.
    public var sculpt: TiledSurface?
    /// Optical Snell refraction & chromatic dispersion strength per pixel (1 channel: 0 none .. 255 crystal glass), when any.
    public var refraction: TiledSurface?

    public init(height: TiledSurface, material: TiledSurface, film: TiledSurface = emptySurface(4, 0), puff: TiledSurface? = nil, puffStyle: TiledSurface? = nil, wax: TiledSurface? = nil, flock: TiledSurface? = nil, reflection: TiledSurface? = nil, sculpt: TiledSurface? = nil, refraction: TiledSurface? = nil) {
        self.height = height
        self.material = material
        self.film = film
        self.puff = puff
        self.puffStyle = puffStyle
        self.wax = wax
        self.flock = flock
        self.reflection = reflection
        self.sculpt = sculpt
        self.refraction = refraction
    }
}

public func emptyThickChannels() -> ThickChannels {
    ThickChannels(height: emptySurface(1, 0), material: emptySurface(4, 0), film: emptySurface(4, 0))
}

/// Whether a layer's thick channels carry any relief, thin-film coat, unpuffed puff paint, wax, flock, reflection, sculpt or refraction.
public func hasThickChannels(_ ch: ThickChannels?) -> Bool {
    guard let ch else { return false }
    return !ch.height.tiles.isEmpty || !ch.film.tiles.isEmpty || !(ch.puff?.tiles.isEmpty ?? true) || !(ch.puffStyle?.tiles.isEmpty ?? true) || !(ch.wax?.tiles.isEmpty ?? true) || !(ch.flock?.tiles.isEmpty ?? true) || !(ch.reflection?.tiles.isEmpty ?? true) || !(ch.sculpt?.tiles.isEmpty ?? true) || !(ch.refraction?.tiles.isEmpty ?? true)
}

/// Viewer tilt for thin-film iridescence and specular highlights (`-1..1` on each axis; `{ 0, 0 }` is straight-on).
public struct PaintViewTilt: Equatable, Sendable {
    public var x: Double = 0
    public var y: Double = 0

    public init(x: Double = 0, y: Double = 0) {
        self.x = x
        self.y = y
    }

    public var json: JSONValue { ["x": .number(x), "y": .number(y)] }
}

public let DEFAULT_VIEW_TILT = PaintViewTilt()

/// View tilt with both axes clamped into `-1..1`; missing fields come from `base`.
public func normalizeViewTilt(x: Double?, y: Double?, _ base: PaintViewTilt = DEFAULT_VIEW_TILT) -> PaintViewTilt {
    func num(_ v: Double?, _ d: Double) -> Double { v.flatMap { $0.isFinite ? $0 : nil } ?? d }
    return PaintViewTilt(
        x: Swift.min(1, Swift.max(-1, num(x, base.x))),
        y: Swift.min(1, Swift.max(-1, num(y, base.y)))
    )
}

public let DEFAULT_LIGHTING = PaintLighting()

/// Point light normalized into range (`normalizePointLight`).
public func normalizePointLight(x: Double?, y: Double?, z: Double?, color: String?, intensity: Double?, radius: Double?, _ base: PaintPointLight = DEFAULT_POINT_LIGHT) -> PaintPointLight {
    func num(_ v: Double?, _ d: Double) -> Double { v.flatMap { $0.isFinite ? $0 : nil } ?? d }
    var col = base.color
    if let rawCol = color, let rgb = parseHexColour(rawCol) {
        col = String(format: "#%02x%02x%02x", rgb[0], rgb[1], rgb[2])
    }
    return PaintPointLight(
        x: num(x, base.x),
        y: num(y, base.y),
        z: Swift.min(1000, Swift.max(12, num(z, base.z))),
        color: col,
        intensity: Swift.min(4, Swift.max(0, num(intensity, base.intensity))),
        radius: Swift.min(4096, Swift.max(16, num(radius, base.radius)))
    )
}

/// Lighting with every field in range; missing fields from `base`.
public func normalizeLighting(azimuth: Double?, elevation: Double?, relief: Double?, emissiveCast: Double? = nil, point: PaintPointLight? = nil, clearPoint: Bool = false, _ base: PaintLighting = DEFAULT_LIGHTING) -> PaintLighting {
    func num(_ v: Double?, _ d: Double) -> Double { v.flatMap { $0.isFinite ? $0 : nil } ?? d }
    var l = PaintLighting()
    l.azimuth = (num(azimuth, base.azimuth).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
    l.elevation = Swift.min(90, Swift.max(5, num(elevation, base.elevation)))
    l.relief = Swift.min(1, Swift.max(0, num(relief, base.relief)))
    if clearPoint {
        l.point = nil
    } else if let pt = point {
        l.point = normalizePointLight(x: pt.x, y: pt.y, z: pt.z, color: pt.color, intensity: pt.intensity, radius: pt.radius, base.point ?? DEFAULT_POINT_LIGHT)
    } else if let basePt = base.point {
        l.point = basePt
    }
    let em = Swift.min(1, Swift.max(0, num(emissiveCast, base.emissiveCast ?? 0)))
    l.emissiveCast = em > 0 ? em : nil
    return l
}

func viewTiltKey(_ v: PaintViewTilt) -> String {
    "\(String(format: "%.3f", v.x))|\(String(format: "%.3f", v.y))"
}

func lightingKey(_ l: PaintLighting) -> String {
    let ptPart = l.point.map { "|\($0.x),\($0.y),\($0.z),\($0.color),\($0.intensity),\($0.radius)" } ?? ""
    return "\(l.azimuth)|\(l.elevation)|\(l.relief)|\(l.emissiveCast ?? 0)\(ptPart)"
}

/// Height in pixels of the full 0..255 range, for the slopes.
private let RELIEF_PX = 7.0
private let AMBIENT = 0.38
private let SCULPT_H_SCALE = 2.4 / 255.0
private let SCULPT_BASE_RELIEF_PX = 22.0
private let SCULPT_SHADOW_STEPS = 26
/// How far (px) a sculpted pixel changes the lighting around it (`SCULPT_LIGHT_REACH` in `thick.ts`):
/// the cast-shadow ray plus its bilinear neighbour and the cavity-AO ring.
let SCULPT_LIGHT_REACH = SCULPT_SHADOW_STEPS + 2
/// How far (px) local point/emissive shadows reach around ridges (`LOCAL_SHADOW_REACH` in `thick.ts`).
public let LOCAL_SHADOW_REACH = 50
private let SQRT1_2 = 0.5.squareRoot()
private let AO_COS = [1.0, SQRT1_2, 0.0, -SQRT1_2, -1.0, -SQRT1_2, 0.0, SQRT1_2]
private let AO_SIN = [0.0, SQRT1_2, 1.0, SQRT1_2, 0.0, -SQRT1_2, -1.0, -SQRT1_2]

/// Light vector (towards the light) for a lighting.
private func lightVector(_ l: PaintLighting) -> (Double, Double, Double) {
    let az = (l.azimuth * Double.pi) / 180
    let el = (l.elevation * Double.pi) / 180
    return (JS.cos(el) * JS.sin(az), -JS.cos(el) * JS.cos(az), JS.sin(el))
}

/// Unit view vector (towards the viewer) from `viewTilt`.
private func viewVector(_ v: PaintViewTilt) -> (Double, Double, Double) {
    let vx = v.x * 1.25
    let vy = v.y * 1.25
    let vz = 1.0
    let len = JS.hypot(vx, vy, vz)
    return (vx / len, vy / len, vz / len)
}

/// Representative R, G, B wavelengths in nanometres for two-beam thin-film interference.
private let FILM_WAVELENGTHS = (630.0, 532.0, 465.0)

/**
 * Two-beam thin-film interference reflectance (`0..1` linear RGB) for an optical path difference
 * `opd = 2 · n · d · cos(θ_t)` in nanometres, with a half-wave phase flip at the air–film boundary:
 * `R(λ) = 0.5 - 0.5 · cos(2π · opd / λ)`.
 */
public func thinFilmRgb(_ opd: Double) -> (Double, Double, Double) {
    let twoPi = 2 * Double.pi * opd
    return (
        0.5 - 0.5 * JS.cos(twoPi / FILM_WAVELENGTHS.0),
        0.5 - 0.5 * JS.cos(twoPi / FILM_WAVELENGTHS.1),
        0.5 - 0.5 * JS.cos(twoPi / FILM_WAVELENGTHS.2)
    )
}

/// How far a glitter flake tilts from flat at most (radians): wider flashes at more angles, fewer at once.
private let FLAKE_SPREAD = (50 * Double.pi) / 180
/// Half-width of a flake's flash (radians): the angle off the mirror direction at which it goes dark.
private let FLAKE_LOBE = (4.5 * Double.pi) / 180
private let FLAKE_LOBE_COS = JS.cos(FLAKE_LOBE)
private let FLAKE_CORE_COS = JS.cos(FLAKE_LOBE * 0.3)
/// Half-width of the broad sheen a flake shows near its flash (radians).
private let FLAKE_SHEEN_COS = JS.cos((20 * Double.pi) / 180)

private func smoothstep(_ a: Double, _ b: Double, _ x: Double) -> Double {
    let t = Swift.max(0, Swift.min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}

/// A saturated rainbow colour (linear RGB 0..1) for hue `h` (0..1, wraps).
private func rainbowRgb(_ h: Double) -> (Double, Double, Double) {
    func f(_ n: Double) -> Double {
        let k = (n + h * 6).truncatingRemainder(dividingBy: 6)
        return 1 - Swift.max(0, Swift.min(1, Swift.min(k, 4 - k)))
    }
    return (f(5), f(3), f(1))
}

/// A glitter flake under one pixel (`glitterFlakeAt`): its normal, own hue, room brightness and pixel cover.
public struct GlitterFlake: Equatable, Sendable {
    public var nx: Double
    public var ny: Double
    public var nz: Double
    public var hue: Double
    public var env: Double
    public var cover: Double
}

/**
 * The glitter flake under layer pixel `(x, y)`, for the film channel's glitter byte `g`, or nil
 * when the pixel falls between flakes (`glitterFlakeAt`). Flakes sit on a staggered grid of
 * `GLITTER_SIZES` cells; each cell's flake is present, placed and tilted by a hash of the cell
 * alone, so a flake is the same on every tile, every render and every machine.
 */
public func glitterFlakeAt(_ x: Int, _ y: Int, _ g: Int) -> GlitterFlake? {
    let dens = Double(g & 31) / 31
    if dens <= 0 { return nil }
    let sizeIndex = (g >> 5) & 3
    let s = GLITTER_SIZES[sizeIndex]
    let cy = Int(JS.floor(Double(y) / s))
    let shift = cy & 1 != 0 ? s * 0.5 : 0
    let cx = Int(JS.floor((Double(x) + shift) / s))
    let salt = 0x6c1 + sizeIndex
    if PixerateRandom.hash2(cx, cy, salt) >= dens { return nil }
    var cover = 1.0
    if s >= 3 {
        // A flake is a little smaller than its cell, placed anywhere in it, so the grid doesn't show;
        // its edge pixels are partly covered.
        let r = s * 0.42
        let jx = (PixerateRandom.hash2(cx, cy, salt + 1) - 0.5) * (s - 2 * r)
        let jy = (PixerateRandom.hash2(cx, cy, salt + 2) - 0.5) * (s - 2 * r)
        let px = Double(x) + 0.5 + shift - (Double(cx) + 0.5) * s - jx
        let py = Double(y) + 0.5 - (Double(cy) + 0.5) * s - jy
        cover = Swift.max(0, Swift.min(1, r + 0.5 - JS.hypot(px, py)))
        if cover <= 0 { return nil }
    }
    let theta = FLAKE_SPREAD * PixerateRandom.hash2(cx, cy, salt + 3).squareRoot()
    let phi = 2 * Double.pi * PixerateRandom.hash2(cx, cy, salt + 4)
    let st = JS.sin(theta)
    return GlitterFlake(nx: st * JS.cos(phi), ny: st * JS.sin(phi), nz: JS.cos(theta), hue: PixerateRandom.hash2(cx, cy, salt + 5), env: 0.45 + 1.1 * PixerateRandom.hash2(cx, cy, salt + 6), cover: cover)
}

private let SPECTRAL_BANDS: [(ior: Double, r: Double, g: Double, b: Double)] = [
    (1.46, 1.0, 0.08, 0.02),
    (1.50, 0.85, 0.52, 0.04),
    (1.54, 0.55, 0.90, 0.08),
    (1.58, 0.06, 0.92, 0.42),
    (1.63, 0.04, 0.58, 0.98),
    (1.69, 0.52, 0.12, 1.0),
]
private let SPECTRAL_SUM_R = 3.02
private let SPECTRAL_SUM_G = 3.12
private let SPECTRAL_SUM_B = 2.54

private struct LocalLight {
    var x: Double
    var y: Double
    var z: Double
    var radius: Double
    var color: (Double, Double, Double)
    var intensity: Double
}

/**
 * One tile of a thick layer lit (`lightTile`): `color` (RGBA, straight), the height, material and
 * thin-film channels of the tile, and the height of its neighbours for the slopes at the border.
 * Returns a new RGBA tile.
 */
func lightTile(_ color: [UInt8], _ height: [UInt8]?, _ heightAround: (Int, Int) -> [UInt8]?, _ material: [UInt8]?, _ light: PaintLighting, _ film: [UInt8]? = nil, _ viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT, _ origin: (x: Int, y: Int) = (0, 0), _ flock: [UInt8]? = nil, _ reflection: [UInt8]? = nil, _ env: ReflectionEnv? = nil, _ layerOffset: LayerOffset = LayerOffset(x: 0, y: 0), _ sculpt: [UInt8]? = nil, _ sculptAround: ((Int, Int) -> [UInt8]?)? = nil, _ refraction: [UInt8]? = nil, _ refractionBackdrop: RefractionBackdrop? = nil, _ emitters: [LightEmitter]? = nil) -> [UInt8] {
    var out = color
    let hasHeight = height != nil && light.relief > 0
    let hasReflection = reflection != nil && env != nil
    let hasRefraction = refraction != nil && refractionBackdrop != nil
    let (localLights, dirScale) = collectLocalLights(light, emitters)
    let hasLocalLights = !localLights.isEmpty
    var hasSculpt = false
    var sculptNeighborhood: [[UInt8]?]? = nil
    var heightNeighborhood: [[UInt8]?]? = nil
    if hasHeight && (sculpt != nil || sculptAround != nil || hasLocalLights) {
        var sn = [[UInt8]?](repeating: nil, count: 9)
        var hn = [[UInt8]?](repeating: nil, count: 9)
        for dy in -1...1 {
            for dx in -1...1 {
                let idx = (dy + 1) * 3 + dx + 1
                let st = dx == 0 && dy == 0 ? sculpt : sculptAround?(dx, dy)
                sn[idx] = st
                if st != nil { hasSculpt = true }
                hn[idx] = dx == 0 && dy == 0 ? height : heightAround(dx, dy)
            }
        }
        sculptNeighborhood = sn
        heightNeighborhood = hn
    }
    if !hasHeight && film == nil && flock == nil && !hasReflection && !hasRefraction && !hasLocalLights { return out }
    let (lx, ly, lz) = lightVector(light)
    let (vx, vy, vz) = viewVector(viewTilt)
    let hl = JS.hypot(lx + vx, ly + vy, lz + vz)
    let hx = hl > 1e-9 ? (lx + vx) / hl : 0
    let hy = hl > 1e-9 ? (ly + vy) / hl : 0
    let hz = hl > 1e-9 ? (lz + vz) / hl : 1
    let k = (RELIEF_PX / 255) * light.relief * 2
    let flatDiffuse = AMBIENT + (1 - AMBIENT) * lz
    var around: [Int: [UInt8]?] = [:]
    func read(_ x: Int, _ y: Int) -> Double {
        guard let height else { return 0 }
        if x >= 0 && y >= 0 && x < TILE && y < TILE { return Double(height[y * TILE + x]) }
        let dx = x < 0 ? -1 : x >= TILE ? 1 : 0
        let dy = y < 0 ? -1 : y >= TILE ? 1 : 0
        let key = (dy + 1) * 3 + dx + 1
        if let hn = heightNeighborhood {
            guard let t = hn[key] else { return 0 }
            return Double(t[(y - dy * TILE) * TILE + (x - dx * TILE)])
        }
        if around[key] == nil { around[key] = .some(heightAround(dx, dy)) }
        guard let t = around[key]! else { return 0 }
        return Double(t[(y - dy * TILE) * TILE + (x - dx * TILE)])
    }
    func readS(_ x: Int, _ y: Int) -> Double {
        guard let sn = sculptNeighborhood else { return 0 }
        if x >= 0 && y >= 0 && x < TILE && y < TILE { return sculpt.map { Double($0[y * TILE + x]) } ?? 0 }
        let dx = x < 0 ? -1 : x >= TILE ? 1 : 0
        let dy = y < 0 ? -1 : y >= TILE ? 1 : 0
        guard let t = sn[(dy + 1) * 3 + dx + 1] else { return 0 }
        return Double(t[(y - dy * TILE) * TILE + (x - dx * TILE)])
    }
    func sampleBilinearH(_ fx: Double, _ fy: Double) -> Double {
        let x0 = Int(JS.floor(fx))
        let y0 = Int(JS.floor(fy))
        let ax = fx - Double(x0)
        let ay = fy - Double(y0)
        let h00 = read(x0, y0)
        let h10 = read(x0 + 1, y0)
        let h01 = read(x0, y0 + 1)
        let h11 = read(x0 + 1, y0 + 1)
        return h00 * (1 - ax) * (1 - ay) + h10 * ax * (1 - ay) + h01 * (1 - ax) * ay + h11 * ax * ay
    }
    let hLen = JS.hypot(lx, ly)
    let invHLen = hLen > 0 ? hLen : 1e-6
    let rx = lx / invHLen
    let ry = ly / invHLen
    let raySlope = lz / invHLen
    let sculptReliefPx = SCULPT_BASE_RELIEF_PX * light.relief
    let sculptFlatDiffuse = 0.35 + 0.65 * Swift.max(0.25, lz)
    var shadowMinX = TILE
    var shadowMaxX = -1
    var shadowMinY = TILE
    var shadowMaxY = -1
    if hasHeight && (hasSculpt || hasLocalLights) {
        if let height {
            for py in 0..<TILE {
                let row = py * TILE
                for px in 0..<TILE where height[row + px] > 0 {
                    if px < shadowMinX { shadowMinX = px }
                    if px > shadowMaxX { shadowMaxX = px }
                    if py < shadowMinY { shadowMinY = py }
                    if py > shadowMaxY { shadowMaxY = py }
                }
            }
            if shadowMaxX >= 0 {
                shadowMinX -= 49
                shadowMaxX += 49
                shadowMinY -= 49
                shadowMaxY += 49
            }
        }
        if let hn = heightNeighborhood {
            if hn[0] != nil || hn[3] != nil || hn[6] != nil {
                shadowMinX = Swift.min(shadowMinX, 0)
                shadowMaxX = Swift.max(shadowMaxX, 49)
            }
            if hn[2] != nil || hn[5] != nil || hn[8] != nil {
                shadowMinX = Swift.min(shadowMinX, TILE - 50)
                shadowMaxX = Swift.max(shadowMaxX, TILE - 1)
            }
            if hn[0] != nil || hn[1] != nil || hn[2] != nil {
                shadowMinY = Swift.min(shadowMinY, 0)
                shadowMaxY = Swift.max(shadowMaxY, 49)
            }
            if hn[6] != nil || hn[7] != nil || hn[8] != nil {
                shadowMinY = Swift.min(shadowMinY, TILE - 50)
                shadowMaxY = Swift.max(shadowMaxY, TILE - 1)
            }
        }
    }
    for y in 0..<TILE {
        for x in 0..<TILE {
            let p = y * TILE + x
            let i = p * 4
            let refr = hasRefraction ? Double(refraction![p]) / 255.0 : 0.0
            if color[i + 3] == 0 && refr <= 0 && !hasLocalLights && (x < shadowMinX || x > shadowMaxX || y < shadowMinY || y > shadowMaxY) { continue }
            let h: UInt8 = hasHeight ? height![p] : 0
            let h0Val = Double(h) * SCULPT_H_SCALE
            var maxBlock = 0.0
            if hasSculpt && hasHeight {
                for d in 1...SCULPT_SHADOW_STEPS {
                    let df = Double(d)
                    let sx = Double(x) + rx * df
                    let sy = Double(y) + ry * df
                    let sh = sampleBilinearH(sx, sy)
                    if !(sh > 0) { continue }
                    let ss = readS(Int(JS.round(sx)), Int(JS.round(sy))) / 255.0
                    if !(ss > 0) { continue }
                    let rayH = h0Val + (df / sculptReliefPx) * raySlope
                    let diffH = sh * SCULPT_H_SCALE - rayH
                    if diffH > 0 {
                        let soft = 1.0 - (df / Double(SCULPT_SHADOW_STEPS)) * 0.45
                        let occ = Swift.min(1.0, diffH * 3.4 * soft) * ss
                        if occ > maxBlock { maxBlock = occ }
                        if maxBlock >= 0.96 { break }
                    }
                }
            }
            var shadowAlpha = maxBlock > 0 ? Swift.min(0.62, maxBlock * 0.56) * dirScale : 0.0
            let wx = Double(origin.x + x + layerOffset.x) + 0.5
            let wy = Double(origin.y + y + layerOffset.y) + 0.5
            let sc = hasSculpt ? (sculpt.map { Double($0[p]) / 255.0 } ?? 0.0) : 0.0
            let fa = film.map { Double($0[i + 3]) / 255 } ?? 0
            let gx = hasHeight ? (read(x + 1, y) - read(x - 1, y)) * 0.5 : 0
            let gy = hasHeight ? (read(x, y + 1) - read(x, y - 1)) * 0.5 : 0
            let hasSlope = hasHeight && (h != 0 || gx != 0 || gy != 0)
            let gb = film.map { Int($0[i + 2]) } ?? 0
            let va = flock.map { Double($0[i]) / 255 } ?? 0
            let refl = hasReflection ? Double(reflection![p]) / 255.0 : 0.0
            if color[i + 3] == 0 && refr <= 0 && !hasLocalLights {
                if shadowAlpha > 0 {
                    out[i] = 18
                    out[i + 1] = 22
                    out[i + 2] = 32
                    out[i + 3] = UInt8(JS.round(shadowAlpha * 255.0))
                }
                continue
            }
            if color[i + 3] > 0 && !hasSlope && fa <= 0 && gb == 0 && va <= 0 && refl <= 0 && sc <= 0 && refr <= 0 && !(maxBlock > 0) && !hasLocalLights { continue }
            var nx = 0.0, ny = 0.0, nz = 1.0
            if (color[i + 3] > 0 || refr > 0) && (hasSlope || (hasHeight && sc > 0)) {
                if hasSlope {
                    nx = -gx * k
                    ny = -gy * k
                    let nl = JS.hypot(nx, ny, 1)
                    nx /= nl
                    ny /= nl
                    nz = 1 / nl
                }
                if sc > 0 {
                    let gx5 =
                        (read(x + 1, y) - read(x - 1, y)) * 0.28 +
                        (read(x + 2, y) - read(x - 2, y)) * 0.11 +
                        (read(x + 1, y - 1) - read(x - 1, y - 1) + read(x + 1, y + 1) - read(x - 1, y + 1)) * 0.14
                    let gy5 =
                        (read(x, y + 1) - read(x, y - 1)) * 0.28 +
                        (read(x, y + 2) - read(x, y - 2)) * 0.11 +
                        (read(x - 1, y + 1) - read(x - 1, y - 1) + read(x + 1, y + 1) - read(x + 1, y - 1)) * 0.14
                    let ks = SCULPT_H_SCALE * sculptReliefPx
                    var snx = -gx5 * ks
                    var sny = -gy5 * ks
                    let snl = JS.hypot(snx, sny, 1)
                    snx /= snl
                    sny /= snl
                    let snz = 1 / snl
                    if sc >= 0.999 {
                        nx = snx; ny = sny; nz = snz
                    } else {
                        let bnx = nx + (snx - nx) * sc
                        let bny = ny + (sny - ny) * sc
                        let bnz = nz + (snz - nz) * sc
                        let bnl = JS.hypot(bnx, bny, bnz)
                        nx = bnx / bnl; ny = bny / bnl; nz = bnz / bnl
                    }
                }
            }
            var filmRgb: (Double, Double, Double)? = nil
            if fa > 0, let film {
                let d = 100 + (Double(film[i]) / 255) * 900
                let ior = 1.2 + (Double(film[i + 1]) / 255) * 0.8
                let nh = Swift.max(0, nx * hx + ny * hy + nz * hz)
                let nv = Swift.max(0, nx * vx + ny * vy + nz * vz)
                let cosThetaI = Swift.max(0, Swift.min(1, nh * nv))
                let sin2ThetaT = (1 - cosThetaI * cosThetaI) / (ior * ior)
                let cosThetaT = Swift.max(0, 1 - sin2ThetaT).squareRoot()
                let opd = 2 * ior * d * cosThetaT
                filmRgb = thinFilmRgb(opd)
            }
            let gloss = material.map { Double($0[i]) / 255 } ?? 0.3
            let metal = material.map { Double($0[i + 1]) / 255 } ?? 0
            var shade = 1.0
            var spec = 0.0
            var ao = 1.0
            if (color[i + 3] > 0 || refr > 0) && (hasSlope || (hasHeight && sc > 0)) {
                var curvature = 0.0
                if sc > 0 {
                    var ringNear = 0.0
                    var ringFar = 0.0
                    for a in 0..<8 {
                        ringNear += read(Int(JS.round(Double(x) + AO_COS[a] * 3)), Int(JS.round(Double(y) + AO_SIN[a] * 3)))
                        ringFar += read(Int(JS.round(Double(x) + AO_COS[a] * 8)), Int(JS.round(Double(y) + AO_SIN[a] * 8)))
                    }
                    let ringNearVal = ringNear * 0.125 * SCULPT_H_SCALE
                    let ringFarVal = ringFar * 0.125 * SCULPT_H_SCALE
                    let valley = Swift.max(0, (ringNearVal - h0Val) * 0.72 + (ringFarVal - h0Val) * 0.52)
                    ao = 1 - sc * Swift.min(0.62, valley * 0.75)
                    curvature = Swift.max(0, h0Val - ringNearVal)
                }
                let dotNL = nx * lx + ny * ly + nz * lz
                let diffuse = Swift.max(0, dotNL)
                let classicShade = (AMBIENT + (1 - AMBIENT) * diffuse) / flatDiffuse
                let shininess = 6 + 90 * gloss
                let nh = Swift.max(0, nx * hx + ny * hy + nz * hz)
                // Only slopes catch a highlight: subtract what a flat surface would show.
                let classicSpec = Swift.max(0, JS.pow(nh, shininess) - JS.pow(hz, shininess)) * (0.25 + 0.75 * gloss) * light.relief * (1 - va)
                if sc > 0 {
                    let shadow = 1 - 0.62 * maxBlock
                    let wrap = Swift.max(0, (dotNL + 0.38) / 1.38)
                    let shadeS = (0.35 * ao + 0.65 * (diffuse * 0.72 + wrap * 0.28) * shadow * (0.72 + 0.28 * ao)) / sculptFlatDiffuse
                    let specBroad = Swift.max(0, JS.pow(nh, 12 + 28 * gloss) - JS.pow(hz, 12 + 28 * gloss)) * 0.24 * gloss
                    let specWet = Swift.max(0, JS.pow(nh, 100 + 185 * gloss) - JS.pow(hz, 100 + 185 * gloss)) * (0.95 + 2.55 * Swift.min(0.95, curvature * 1.9)) * gloss
                    let specS = (specBroad + specWet) * (0.2 + 0.8 * shadow) * light.relief * (1 - va)
                    shade = classicShade + (shadeS - classicShade) * sc
                    spec = classicSpec + (specS - classicSpec) * sc
                } else {
                    shade = classicShade * (1 - 0.62 * maxBlock)
                    spec = classicSpec * (1 - 0.62 * maxBlock)
                }
            } else if maxBlock > 0 {
                shade = 1 - 0.62 * maxBlock
            }
            // Flocked velvet: a matte pile whose tone and sheen follow the fibres' direction (see `Flock.swift`).
            let velvet = va > 0 ? velvetShade(flock!, i, origin.x + x, origin.y + y, nx, ny, nz, vx, vy, vz, hx, hy, hz) : nil
            var envRgb: (Double, Double, Double)? = nil
            var studioMul = 1.0
            var studioSpec = 0.0
            var fresnelTerm = 0.0
            if refl > 0, let env {
                let dotNV = Swift.max(0.0, Swift.min(1.0, nx * vx + ny * vy + nz * vz))
                let rx = 2.0 * dotNV * nx - vx
                let ry = 2.0 * dotNV * ny - vy
                let rz = 2.0 * dotNV * nz - vz
                let denom = Swift.max(0.25, Swift.abs(rz) + 0.35)
                let sx = Double(origin.x + x + layerOffset.x) + 0.5 + (rx / denom) * env.reach
                let sy = Double(origin.y + y + layerOffset.y) + 0.5 + (ry / denom) * env.reach
                envRgb = sampleReflectionEnv(env, sx, sy, gloss)
                let rl = Swift.max(0.0, rx * lx + ry * ly + rz * lz)
                let skyBand = 0.5 + 0.5 * -ry
                let hd = (ry + 0.12) * 3.2
                let horizonDip = 1.0 - 0.55 * JS.exp(-(hd * hd)) * (1.0 - nz * 0.65)
                studioMul = (0.52 + 0.55 * skyBand) * horizonDip
                studioSpec = JS.pow(rl, 14.0 + 90.0 * gloss) * (0.45 + 0.75 * gloss) * (1.0 - va)
                fresnelTerm = JS.pow(1.0 - dotNV, 5.0)
            }
            // Glitter: a mirror flake tilted from the paint's surface flashes where its tilt sends the light to the viewer.
            let flake = gb != 0 ? glitterFlakeAt(origin.x + x, origin.y + y, gb) : nil
            var flash = 0.0
            var sheen = 0.0
            var flakeArr: [Double]? = nil
            if let flake {
                var fx = flake.nx + nx * flake.nz
                var fy = flake.ny + ny * flake.nz
                var fz = flake.nz * nz
                let fl = JS.hypot(fx, fy, fz)
                fx /= fl
                fy /= fl
                fz /= fl
                let fh = fx * hx + fy * hy + fz * hz
                flash = smoothstep(FLAKE_LOBE_COS, FLAKE_CORE_COS, fh)
                sheen = smoothstep(FLAKE_SHEEN_COS, 1, fh)
                if gb & 128 != 0 {
                    let rgb = rainbowRgb(flake.hue + (1 - fh) * 9)
                    flakeArr = [rgb.0, rgb.1, rgb.2]
                }
            }
            var refrArr: [Double]? = nil
            var refrFresnel = 0.0
            var refrCaustic = 1.0
            var refrSpec = 0.0
            if refr > 0, let refractionBackdrop {
                let dotNV = Swift.max(0.0, Swift.min(1.0, nx * vx + ny * vy + nz * vz))
                let depth = (Double(Swift.max(8, Int(h))) / 255.0) * 64.0 * (0.35 + 0.65 * refr)
                let cx = Double(origin.x + x + layerOffset.x) + 0.5
                let cy = Double(origin.y + y + layerOffset.y) + 0.5
                let ix = -vx
                let iy = -vy
                let iz = -vz
                let cosi = dotNV
                var sumR = 0.0
                var sumG = 0.0
                var sumB = 0.0
                for band in SPECTRAL_BANDS {
                    let eta = 1.0 / band.ior
                    let rad = 1.0 - eta * eta * (1.0 - cosi * cosi)
                    let rx: Double
                    let ry: Double
                    let rz: Double
                    if rad < 0.0 {
                        let dotNI = nx * ix + ny * iy + nz * iz
                        rx = ix - 2.0 * dotNI * nx
                        ry = iy - 2.0 * dotNI * ny
                        rz = iz - 2.0 * dotNI * nz
                    } else {
                        let sk = JS.sqrt(rad)
                        let fac = eta * cosi - sk
                        rx = eta * ix + fac * nx
                        ry = eta * iy + fac * ny
                        rz = eta * iz + fac * nz
                    }
                    let tz = Swift.max(0.22, Swift.abs(rz))
                    let sample = sampleRefractionBackdrop(refractionBackdrop, cx + (rx / tz) * depth, cy + (ry / tz) * depth)
                    sumR += sample.0 * band.r
                    sumG += sample.1 * band.g
                    sumB += sample.2 * band.b
                }
                refrArr = [sumR / SPECTRAL_SUM_R, sumG / SPECTRAL_SUM_G, sumB / SPECTRAL_SUM_B]
                refrFresnel = 0.04 + 0.96 * JS.pow(1.0 - dotNV, 4.0)
                refrCaustic = 0.95 + 0.24 * smoothstep(0.55, 0.96, nz)
                let nh = Swift.max(0.0, nx * hx + ny * hy + nz * hz)
                refrSpec = (JS.pow(nh, 120.0) * 1.15 + JS.pow(nh, 22.0) * 0.2) * (1.0 - va)
            }
            var localDiff0 = 0.0, localDiff1 = 0.0, localDiff2 = 0.0
            var localSpec0 = 0.0, localSpec1 = 0.0, localSpec2 = 0.0
            var localShadowAlpha = 0.0
            if hasLocalLights {
                let isOpaque = color[i + 3] > 0
                let localHScale = (sc > 0 || hasSculpt) ? SCULPT_H_SCALE : (RELIEF_PX / 255.0) * light.relief * 0.55
                let localReliefPx = (sc > 0 || hasSculpt) ? sculptReliefPx : Swift.max(4.0, RELIEF_PX * light.relief)
                let h0Local = Double(h) * localHScale
                let shininessL = 6.0 + 90.0 * gloss
                for em in localLights {
                    let dxL = em.x - wx
                    let dyL = em.y - wy
                    let dzL = em.z
                    let xyDist = JS.hypot(dxL, dyL)
                    let dLen = JS.hypot(dxL, dyL, dzL)
                    let atten = em.intensity / (1.0 + (dLen * dLen) / (em.radius * em.radius))
                    if atten < 0.008 { continue }
                    let invD = 1.0 / Swift.max(1.0, dLen)
                    let lxL = dxL * invD
                    let lyL = dyL * invD
                    let lzL = dzL * invD
                    var blockL = 0.0
                    if hasHeight && xyDist >= 2.0 {
                        let dirX = dxL / xyDist
                        let dirY = dyL / xyDist
                        let raySlopeL = lzL / Swift.max(0.2, JS.hypot(lxL, lyL))
                        let maxStepsL = Swift.min(hasSculpt ? 24 : 18, Int(JS.floor(xyDist * 0.5)))
                        if maxStepsL >= 1 {
                            for step in 1...maxStepsL {
                                let dist = Double(step) * 2.0
                                let sh = sampleBilinearH(Double(x) + dirX * dist, Double(y) + dirY * dist)
                                if !(sh > 0) { continue }
                                let rayH = h0Local + (dist / localReliefPx) * raySlopeL
                                let diffH = sh * localHScale - rayH
                                if diffH > 0 {
                                    let occ = Swift.min(1.0, diffH * 3.2 * (1.0 - (Double(step) / Double(maxStepsL + 2)) * 0.45))
                                    if occ > blockL { blockL = occ }
                                    if blockL >= 0.96 { break }
                                }
                            }
                        }
                    }
                    if !isOpaque {
                        if blockL > 0 { localShadowAlpha = Swift.max(localShadowAlpha, blockL * Swift.min(1.0, atten) * 0.52) }
                        continue
                    }
                    let dotNLL = nx * lxL + ny * lyL + nz * lzL
                    let ndl = Swift.max(0.0, dotNLL)
                    let wrapL = Swift.max(0.0, (dotNLL + 0.35) / 1.35)
                    let diffL = (0.14 + 0.86 * (ndl * 0.78 + wrapL * 0.22)) * (1.0 - blockL * 0.82) * ao
                    let hxRaw = lxL + vx
                    let hyRaw = lyL + vy
                    let hzRaw = lzL + vz
                    let hLenL = JS.hypot(hxRaw, hyRaw, hzRaw)
                    let invHLenL = hLenL != 0 ? hLenL : 1.0
                    let nhL = Swift.max(0.0, (nx * hxRaw + ny * hyRaw + nz * hzRaw) / invHLenL)
                    let specL = (hasSlope || (hasHeight && sc > 0))
                        ? (JS.pow(nhL, Swift.max(16.0, shininessL)) * 0.55 + JS.pow(nhL, 16.0) * 0.14) * (0.25 + 0.75 * gloss) * light.relief * (1.0 - va) * (1.0 - blockL * 0.88)
                        : 0.0
                    localDiff0 += diffL * em.color.0 * atten
                    localDiff1 += diffL * em.color.1 * atten
                    localDiff2 += diffL * em.color.2 * atten
                    localSpec0 += specL * em.color.0 * atten
                    localSpec1 += specL * em.color.1 * atten
                    localSpec2 += specL * em.color.2 * atten
                }
                if !isOpaque && refr <= 0 {
                    shadowAlpha = Swift.max(shadowAlpha, localShadowAlpha)
                    if shadowAlpha > 0 {
                        out[i] = 18
                        out[i + 1] = 22
                        out[i + 2] = 32
                        out[i + 3] = UInt8(JS.round(Swift.min(0.66, shadowAlpha) * 255.0))
                    }
                    continue
                }
            }
            let fArr: [Double]? = filmRgb.map { [$0.0, $0.1, $0.2] }
            let coolShadow = maxBlock > 0 ? 0.62 * maxBlock * 0.035 * (sc > 0 ? sc : 1) : 0.0
            for c in 0..<3 {
                let a = SRGB_TO_LINEAR[Int(color[i + c])]
                let fc = fArr?[c] ?? a
                let effShade = c == 2 ? shade + coolShadow : shade
                let diffAlbedo = fa > 0 ? a * (1 - fa * 0.75) + fc * fa * (0.45 + 0.55 * a) : a
                let tint = metal * a + (1 - metal)
                let specTint = fa > 0 ? tint * (1 - fa) + fc * fa : tint
                var v: Double
                if hasSlope || (hasHeight && sc > 0) {
                    v = diffAlbedo * effShade * (1 - 0.35 * metal) + spec * specTint * (1 + metal)
                } else {
                    v = maxBlock > 0 ? diffAlbedo * effShade : diffAlbedo
                }
                if hasLocalLights {
                    let ldC = c == 0 ? localDiff0 : c == 1 ? localDiff1 : localDiff2
                    let lsC = c == 0 ? localSpec0 : c == 1 ? localSpec1 : localSpec2
                    v = v * dirScale + diffAlbedo * ldC * (1.0 - 0.35 * metal) + lsC * specTint * (1.0 + metal)
                }
                if let velvet {
                    let vv = v * velvet.tone + velvet.sheen * (0.12 + 0.6 * a) * (0.5 + 0.5 * shade)
                    v += (vv - v) * va
                }
                if let envRgb {
                    let eCh = c == 0 ? envRgb.0 : c == 1 ? envRgb.1 : envRgb.2
                    let f0 = 0.08 * (1.0 - metal) + (0.55 + 0.45 * a) * metal
                    let fresnel = f0 + (1.0 - f0) * fresnelTerm
                    let reflTint = (1.0 - metal) + metal * (0.28 + 0.72 * a)
                    let reflColor = eCh * studioMul * reflTint + studioSpec * reflTint
                    let reflMix = refl * (0.45 + 0.55 * fresnel) * (1.0 - va)
                    v = v * (1.0 - reflMix * (0.55 + 0.35 * metal)) + reflColor * reflMix
                }
                if let refrArr {
                    let envSky = c == 2 ? 0.58 : c == 1 ? 0.55 : 0.52
                    let glassV = refrArr[c] * refrCaustic * (1.0 - refrFresnel * 0.35) + refrFresnel * envSky + refrSpec
                    let colorAlpha = Double(color[i + 3]) / 255.0
                    let glassMix = colorAlpha > 0 ? refr + (1.0 - refr) * (1.0 - colorAlpha) : 1.0
                    v += (glassV - v) * glassMix
                }
                if let flake {
                    // The flake's colour: rainbow, the film's colour on a film, or the paint's own, deeper (metallic).
                    // Holographic flakes are silver until they catch the light, then split it into a rainbow.
                    // Each flake mirrors a different part of the room, so unlit flakes vary in brightness.
                    let tint = flakeArr?[c] ?? fc
                    let base = flakeArr != nil ? 0.16 + a * 0.3 + tint * 0.08 : fArr != nil ? fc : a * (0.55 + 0.35 * a)
                    let vf = base * flake.env * (0.6 + 0.4 * shade) + sheen * sheen * tint * 1.1 + flash * (tint * 2.5 + 1.2)
                    v += (vf - v) * flake.cover
                }
                out[i + c] = UInt8(linearToSrgb8(v))
            }
            if refrArr != nil && color[i + 3] < 255 {
                let refrA = UInt8(JS.round(smoothstep(0.02, 0.35, refr) * 255.0))
                if refrA > out[i + 3] { out[i + 3] = refrA }
            }
            if shadowAlpha > 0 && out[i + 3] < 255 {
                let srcA = Double(out[i + 3]) / 255.0
                let combA = srcA + shadowAlpha * (1.0 - srcA)
                let wPaint = combA > 0 ? srcA / combA : 1.0
                out[i] = UInt8(JS.round(18.0 * (1.0 - wPaint) + Double(out[i]) * wPaint))
                out[i + 1] = UInt8(JS.round(22.0 * (1.0 - wPaint) + Double(out[i + 1]) * wPaint))
                out[i + 2] = UInt8(JS.round(32.0 * (1.0 - wPaint) + Double(out[i + 2]) * wPaint))
                out[i + 3] = UInt8(JS.round(combA * 255.0))
            }
        }
    }
    return out
}

private func expandTile(_ t: Tile, _ channels: Int) -> [UInt8] {
    if t.data.count == TILE * TILE * channels { return t.data }
    let u = t.uniform ?? 0
    if channels == 1 { return [UInt8](repeating: UInt8(u & 255), count: TILE * TILE) }
    var out = [UInt8](repeating: 0, count: TILE * TILE * 4)
    let b0 = UInt8((u >> 24) & 255), b1 = UInt8((u >> 16) & 255), b2 = UInt8((u >> 8) & 255), b3 = UInt8(u & 255)
    for i in stride(from: 0, to: out.count, by: 4) {
        out[i] = b0; out[i + 1] = b1; out[i + 2] = b2; out[i + 3] = b3
    }
    return out
}

private func collectLocalLights(_ light: PaintLighting, _ emitters: [LightEmitter]?) -> (lights: [LocalLight], dirScale: Double) {
    var localLights: [LocalLight] = []
    if let pt = light.point, pt.intensity > 0 {
        let rgb = parseHexColour(pt.color) ?? [255, 245, 230]
        localLights.append(LocalLight(x: pt.x, y: pt.y, z: pt.z, radius: pt.radius, color: (SRGB_TO_LINEAR[rgb[0]], SRGB_TO_LINEAR[rgb[1]], SRGB_TO_LINEAR[rgb[2]]), intensity: pt.intensity))
    }
    let emCast = light.emissiveCast ?? 0.0
    if emCast > 0, let emitters, !emitters.isEmpty {
        for em in emitters where em.intensity * emCast > 0 {
            localLights.append(LocalLight(x: em.x, y: em.y, z: em.z, radius: em.radius, color: em.color, intensity: em.intensity * emCast))
        }
    }
    let dirScale = (light.point?.intensity ?? 0) > 0 ? 0.22 : (emCast > 0 && !(emitters?.isEmpty ?? true) ? 1.0 - 0.55 * emCast : 1.0)
    return (localLights, dirScale)
}

/// Applies the movable point light and emissive-paint lights to a paper RGBA tile post-cache (`shadePaperLocalLights` in `thick.ts`).
public func shadePaperLocalLights(_ pixels: [UInt8], _ rect: RasterRect, _ light: PaintLighting, _ emitters: [LightEmitter]? = nil) -> [UInt8] {
    let (all, dirScale) = collectLocalLights(light, emitters)
    if all.isEmpty { return pixels }
    var out = pixels
    let w = rect.width, h = rect.height
    // Skip, for the whole rect, the lights that do not reach even its nearest pixel (`thick.ts`);
    // with none left the paper is only scaled, by a table.
    let rx = Double(rect.x), ry = Double(rect.y)
    let lights = all.filter { em in
        let dx = em.x - Swift.min(Swift.max(em.x, rx + 0.5), rx + Double(w) - 0.5)
        let dy = em.y - Swift.min(Swift.max(em.y, ry + 0.5), ry + Double(h) - 0.5)
        let d2 = dx * dx + dy * dy + em.z * em.z
        return em.intensity / (1.0 + d2 / (em.radius * em.radius)) >= 0.008 * (1.0 - 1e-9)
    }
    if lights.isEmpty {
        var table = [UInt8](repeating: 0, count: 256)
        for v in 0..<256 { table[v] = UInt8(linearToSrgb8(SRGB_TO_LINEAR[v] * (dirScale + 0.0))) }
        var i = 0
        while i < out.count {
            if out[i + 3] != 0 {
                out[i] = table[Int(pixels[i])]
                out[i + 1] = table[Int(pixels[i + 1])]
                out[i + 2] = table[Int(pixels[i + 2])]
            }
            i += 4
        }
        return out
    }
    for py in 0..<h {
        let wy = Double(rect.y + py) + 0.5
        for px in 0..<w {
            let i = (py * w + px) * 4
            if out[i + 3] == 0 { continue }
            let wx = Double(rect.x + px) + 0.5
            var ld0 = 0.0, ld1 = 0.0, ld2 = 0.0
            for em in lights {
                let dx = em.x - wx, dy = em.y - wy, dz = em.z
                let dLen = JS.hypot(dx, dy, dz)
                let atten = em.intensity / (1.0 + (dLen * dLen) / (em.radius * em.radius))
                if atten < 0.008 { continue }
                let lz = dz / Swift.max(1.0, dLen)
                let ndl = Swift.max(0.0, lz)
                let wrap = Swift.max(0.0, (lz + 0.35) / 1.35)
                let diffL = (0.14 + 0.86 * (ndl * 0.78 + wrap * 0.22)) * atten
                ld0 += diffL * em.color.0
                ld1 += diffL * em.color.1
                ld2 += diffL * em.color.2
            }
            out[i] = UInt8(linearToSrgb8(SRGB_TO_LINEAR[Int(pixels[i])] * (dirScale + ld0)))
            out[i + 1] = UInt8(linearToSrgb8(SRGB_TO_LINEAR[Int(pixels[i + 1])] * (dirScale + ld1)))
            out[i + 2] = UInt8(linearToSrgb8(SRGB_TO_LINEAR[Int(pixels[i + 2])] * (dirScale + ld2)))
        }
    }
    return out
}

private func tileBoundsRect(_ surface: TiledSurface, margin: Int = 0) -> RasterRect? {
    if surface.tiles.isEmpty { return nil }
    var minTx = Int.max, minTy = Int.max, maxTx = Int.min, maxTy = Int.min
    for (key, _) in surface.tiles {
        let (tx, ty) = tileCoord(key)
        if tx < minTx { minTx = tx }
        if ty < minTy { minTy = ty }
        if tx > maxTx { maxTx = tx }
        if ty > maxTy { maxTy = ty }
    }
    return RasterRect(
        x: minTx * TILE - margin,
        y: minTy * TILE - margin,
        width: (maxTx - minTx + 1) * TILE + 2 * margin,
        height: (maxTy - minTy + 1) * TILE + 2 * margin
    )
}

private func unionRects(_ rects: [RasterRect?]) -> RasterRect? {
    var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
    for r in rects {
        guard let r, r.width > 0, r.height > 0 else { continue }
        if r.x < x0 { x0 = r.x }
        if r.y < y0 { y0 = r.y }
        if r.x + r.width > x1 { x1 = r.x + r.width }
        if r.y + r.height > y1 { y1 = r.y + r.height }
    }
    return x1 > x0 && y1 > y0 ? RasterRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0) : nil
}

private func channelSignature(_ prefix: String, _ surface: TiledSurface?, keep: inout [Tile]) -> String {
    guard let surface, !surface.tiles.isEmpty else { return "\(prefix):0" }
    var items: [(TileKey, Tile)] = []
    for (k, v) in surface.tiles { items.append((k, v)) }
    items.sort { $0.0 < $1.0 }
    var parts = [prefix]
    for (k, v) in items {
        keep.append(v)
        let idVal = UInt(bitPattern: ObjectIdentifier(v))
        parts.append("\(k)=\(idVal)")
    }
    return parts.joined(separator: ",")
}

/// The tiles a resident GPU layer was uploaded from, per channel (nil: channel not uploaded).
private struct GpuLayerTiles {
    var c: [TileKey: Tile]
    var h: [TileKey: Tile]?
    var m: [TileKey: Tile]?
    var s: [TileKey: Tile]?
}

private func tileDict(_ surface: TiledSurface) -> [TileKey: Tile] {
    var d: [TileKey: Tile] = [:]
    for (k, v) in surface.tiles { d[k] = v }
    return d
}

private enum ChangedTiles { case none, all, rect(RasterRect) }

/// The part of `rect` whose tiles differ between two uploads (`thick.ts` `changedTilesRect`).
private func changedTilesRect(_ prev: GpuLayerTiles, _ cur: GpuLayerTiles, _ rect: RasterRect) -> ChangedTiles {
    var dirty: RasterRect? = nil
    for (a, b) in [(Optional(prev.c), Optional(cur.c)), (prev.h, cur.h), (prev.m, cur.m), (prev.s, cur.s)] {
        if (a == nil) != (b == nil) { return .all }
        guard let a, let b else { continue }
        func visit(_ key: TileKey) {
            if a[key] === b[key] { return }
            let (tx, ty) = tileCoord(key)
            dirty = unionRects([dirty, RasterRect(x: tx * TILE, y: ty * TILE, width: TILE, height: TILE)])
        }
        for key in a.keys { visit(key) }
        for key in b.keys where a[key] == nil { visit(key) }
    }
    guard let dirty else { return .none }
    if let clipped = clipRect(dirty, rect) { return .rect(clipped) }
    return .none
}

private func clipRect(_ a: RasterRect, _ b: RasterRect) -> RasterRect? {
    let x0 = Swift.max(a.x, b.x), y0 = Swift.max(a.y, b.y)
    let x1 = Swift.min(a.x + a.width, b.x + b.width), y1 = Swift.min(a.y + a.height, b.y + b.height)
    return x1 > x0 && y1 > y0 ? RasterRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0) : nil
}

struct LitCacheGpuOptions {
    var engine: ThickLightingMetalEngine?
    var layerId: String
    var onGpu: (() -> Void)?
    var onFallback: ((String) -> Void)?
}

/// Cache of lit tiles for one layer, by the identity of their inputs (`LitCache`).
final class LitCache {
    private var tiles: [TileKey: (inputs: [ObjectIdentifier?], keep: [Tile], envRef: ReflectionEnv?, refrRef: RefractionBackdrop?, light: PaintLighting, viewTilt: PaintViewTilt, ferroKey: String, tile: Tile)] = [:]
    /// The last GPU-lit frame: its key, inputs and output, so a stroke relights only what it changed.
    private var gpuState: (key: String, lk: String, rect: RasterRect, surfaceKey: String, tiles: GpuLayerTiles, surface: TiledSurface)? = nil

    /// The layer's pixels lit (tiles without relief, thin film or ferrofluid nearby are the colour tiles themselves).
    /// Without ferrofluid this is the thick-paint / thin-film pass; with it, `litFerro` (see `thick.ts`).
    func lit(_ color: TiledSurface, _ ch: ThickChannels, _ light: PaintLighting, _ viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT, _ ferro: FerroLayerInput? = nil, _ age: PaintAgeSettings? = nil, _ layerCount: Int = 1, _ offset: LayerOffset = LayerOffset(x: 0, y: 0), _ env: ReflectionEnv? = nil, _ refractionBackdrop: RefractionBackdrop? = nil, _ emitters: [LightEmitter]? = nil, _ gpu: LitCacheGpuOptions? = nil) -> TiledSurface {
        let activeEmitters = (light.emissiveCast ?? 0) > 0 && !(emitters?.isEmpty ?? true) ? emitters : nil
        if let ferro, !ferro.surface.tiles.isEmpty { return litFerro(color, ch, light, viewTilt, ferro, offset, activeEmitters) }
        let hasCracks = age != nil && isAgeActive(age!) && age!.cracks > 0 && light.relief > 0
        let hasHeight = (!ch.height.tiles.isEmpty || hasCracks) && light.relief > 0
        let sculptTiles = ch.sculpt?.tiles
        let hasSculpt = hasHeight && !(sculptTiles?.isEmpty ?? true)
        let hasFilm = !ch.film.tiles.isEmpty
        let flockTiles = ch.flock?.tiles
        let hasFlock = !(flockTiles?.isEmpty ?? true)
        let reflTiles = ch.reflection?.tiles
        let hasReflection = env != nil && !(reflTiles?.isEmpty ?? true)
        let refrTiles = ch.refraction?.tiles
        let hasRefraction = refractionBackdrop != nil && !(refrTiles?.isEmpty ?? true)
        let hasLocalLights = (light.point != nil && (light.point?.intensity ?? 0) > 0) || activeEmitters != nil
        if !hasHeight && !hasFilm && !hasFlock && !hasReflection && !hasRefraction && !hasLocalLights { return color }
        let emKey = activeEmitters != nil ? "|\(lightEmittersKey(activeEmitters))" : ""
        let ck = "\(hasCracks ? "\(ageKey(age!))|\(layerCount)" : "")\(hasCracks || hasReflection || hasRefraction || hasLocalLights ? "|\(offset.x),\(offset.y)" : "")\(emKey)"
        if let gpu, let engine = gpu.engine, !hasFilm && !hasFlock && !hasReflection && !hasRefraction && !hasCracks {
            let rect = unionRects([
                tileBoundsRect(color, margin: 0),
                hasHeight ? tileBoundsRect(ch.height, margin: hasLocalLights ? LOCAL_SHADOW_REACH : 2) : nil,
                hasSculpt ? tileBoundsRect(ch.sculpt!, margin: hasLocalLights ? LOCAL_SHADOW_REACH : SCULPT_LIGHT_REACH) : nil,
            ])
            guard let rect else { return color }
            if rect.width <= 4096, rect.height <= 4096 {
                var keep: [Tile] = []
                let surfaceKey = [
                    "\(rect.x),\(rect.y),\(rect.width),\(rect.height)",
                    channelSignature("c", color, keep: &keep),
                    channelSignature("h", hasHeight ? ch.height : nil, keep: &keep),
                    channelSignature("m", ch.material, keep: &keep),
                    channelSignature("s", hasSculpt ? ch.sculpt : nil, keep: &keep),
                ].joined(separator: "|")
                let lk = "\(lightingKey(light))|\(viewTiltKey(viewTilt))\(ck)"
                let frameKey = "\(surfaceKey)|\(lk)"
                let prev = gpuState
                if let prev, prev.key == frameKey {
                    gpu.onGpu?()
                    return prev.surface
                }
                _ = keep
                let tiles = GpuLayerTiles(
                    c: tileDict(color),
                    h: hasHeight ? tileDict(ch.height) : nil,
                    m: !ch.material.tiles.isEmpty ? tileDict(ch.material) : nil,
                    s: hasSculpt ? tileDict(ch.sculpt!) : nil
                )
                var gpuLight = light
                if !hasHeight { gpuLight.relief = 0 }
                let origin = (rect.x + offset.x, rect.y + offset.y)
                let emit = activeEmitters ?? []
                var outSurface: TiledSurface? = nil
                // Same bounds and lighting, some tiles changed (a stroke): upload those tiles and
                // relight only them plus the reach of their shadows (`thick.ts`).
                if let prev, prev.rect == rect, prev.lk == lk, engine.hasLayer(gpu.layerId, surfaceKey: prev.surfaceKey),
                   case .rect(let dirty) = changedTilesRect(prev.tiles, tiles, rect) {
                    let local = RasterRect(x: dirty.x - rect.x, y: dirty.y - rect.y, width: dirty.width, height: dirty.height)
                    let updated = engine.updateLayerRegion(
                        gpu.layerId,
                        surfaceKey: surfaceKey,
                        region: local,
                        color: readRegion(color, dirty),
                        heightMap: hasHeight ? readRegion(ch.height, dirty) : [UInt8](repeating: 0, count: dirty.width * dirty.height),
                        material: tiles.m != nil ? readRegion(ch.material, dirty) : nil,
                        sculpt: tiles.s != nil ? readRegion(ch.sculpt!, dirty) : nil
                    )
                    if updated {
                        let reach = (hasLocalLights ? LOCAL_SHADOW_REACH : SCULPT_LIGHT_REACH) + 2
                        let relit = clipRect(RasterRect(x: dirty.x - reach, y: dirty.y - reach, width: dirty.width + 2 * reach, height: dirty.height + 2 * reach), rect)!
                        if let px = engine.renderLayer(gpu.layerId, origin: origin, lighting: gpuLight, emitters: emit, viewTilt: viewTilt, region: RasterRect(x: relit.x - rect.x, y: relit.y - rect.y, width: relit.width, height: relit.height)) {
                            outSurface = writeRegion(prev.surface, relit, px)
                        }
                    }
                }
                if outSurface == nil {
                    var uploaded = engine.hasLayer(gpu.layerId, surfaceKey: surfaceKey)
                    if !uploaded {
                        let cBytes = readRegion(color, rect)
                        let hBytes = hasHeight ? readRegion(ch.height, rect) : [UInt8](repeating: 0, count: rect.width * rect.height)
                        let mBytes = tiles.m != nil ? readRegion(ch.material, rect) : nil
                        let sBytes = tiles.s != nil ? readRegion(ch.sculpt!, rect) : nil
                        uploaded = engine.uploadLayer(gpu.layerId, surfaceKey: surfaceKey, width: rect.width, height: rect.height, color: cBytes, heightMap: hBytes, material: mBytes, sculpt: sBytes)
                    }
                    if uploaded, let px = engine.renderLayer(gpu.layerId, origin: origin, lighting: gpuLight, emitters: emit, viewTilt: viewTilt) {
                        outSurface = surfaceFromPixels(width: rect.width, height: rect.height, data: px, channels: 4, x: rect.x, y: rect.y)
                    }
                }
                if let outSurface {
                    gpuState = (frameKey, lk, rect, surfaceKey, tiles, outSurface)
                    gpu.onGpu?()
                    return outSurface
                }
                gpuState = nil
                gpu.onFallback?(engine.uploadRefusal ?? "Metal lighting render failed")
            } else {
                gpu.onFallback?("Layer bounds exceed 4096 px GPU texture limit")
            }
        }
        var out = color.tiles
        var keys = Set<TileKey>()
        var allKeys: [TileKey] = []
        for (key, _) in color.tiles {
            if keys.insert(key).inserted { allKeys.append(key) }
        }
        if hasSculpt, let sculptTiles {
            for (skey, _) in sculptTiles {
                let (stx, sty) = tileCoord(skey)
                for dy in -1...1 {
                    for dx in -1...1 {
                        let nk = tileKeyIn(stx + dx, sty + dy)
                        if nk >= 0, keys.insert(nk).inserted { allKeys.append(nk) }
                    }
                }
            }
        } else if hasHeight && hasLocalLights {
            for (hkey, _) in ch.height.tiles {
                let (htx, hty) = tileCoord(hkey)
                for dy in -1...1 {
                    for dx in -1...1 {
                        let nk = tileKeyIn(htx + dx, hty + dy)
                        if nk >= 0, keys.insert(nk).inserted { allKeys.append(nk) }
                    }
                }
            }
        }
        if hasRefraction, let refrTiles {
            for (rkey, _) in refrTiles {
                if keys.insert(rkey).inserted { allKeys.append(rkey) }
            }
        }
        var work: [(key: TileKey, tile: Tile?, material: Tile?, film: Tile?, flock: Tile?, reflection: Tile?, sculpt: Tile?, refraction: Tile?, inputs: [ObjectIdentifier?], keep: [Tile])] = []
        for key in allKeys {
            let tile = color.tiles.get(key)
            let (tx, ty) = tileCoord(key)
            func around(_ dx: Int, _ dy: Int) -> Tile? { hasHeight ? ch.height.tiles.get(tileKeyIn(tx + dx, ty + dy)) : nil }
            let f = ch.film.tiles.get(key)
            let fk = hasFlock ? flockTiles!.get(key) : nil
            let rf = hasReflection ? reflTiles!.get(key) : nil
            let scTile = hasSculpt ? sculptTiles!.get(key) : nil
            var anySculptAround = scTile != nil
            if hasSculpt, !anySculptAround, let sculptTiles {
                for dy in -1...1 where !anySculptAround {
                    for dx in -1...1 where !anySculptAround {
                        if sculptTiles.get(tileKeyIn(tx + dx, ty + dy)) != nil { anySculptAround = true }
                    }
                }
            }
            let rfr = hasRefraction ? refrTiles!.get(key) : nil
            var any = f != nil || fk != nil || rf != nil || rfr != nil || hasCracks || anySculptAround
            if hasHeight && !any {
                for dy in -1...1 where !any { for dx in -1...1 where !any { if around(dx, dy) != nil { any = true } } }
            }
            let anyLocalShadowAround = hasLocalLights && any
            if tile == nil && !anySculptAround && rfr == nil && !anyLocalShadowAround { continue }
            if !any && !hasLocalLights { continue }
            let m = hasHeight || rf != nil || anySculptAround || rfr != nil ? ch.material.tiles.get(key) : nil
            var inputs: [ObjectIdentifier?] = [tile.map(ObjectIdentifier.init), m.map(ObjectIdentifier.init), f.map(ObjectIdentifier.init), fk.map(ObjectIdentifier.init), rf.map(ObjectIdentifier.init), rf != nil ? env.map(ObjectIdentifier.init) : nil, scTile.map(ObjectIdentifier.init), rfr.map(ObjectIdentifier.init), rfr != nil ? refractionBackdrop.map(ObjectIdentifier.init) : nil]
            // The tiles the identifiers stand for, held while the entry lives so an identifier can't be reused.
            var keep: [Tile] = []
            if let tile { keep.append(tile) }
            for t in [m, f, fk, rf, scTile, rfr] { if let t { keep.append(t) } }
            for dy in -1...1 {
                for dx in -1...1 {
                    let a = around(dx, dy)
                    inputs.append(a.map(ObjectIdentifier.init))
                    if let a { keep.append(a) }
                    if hasSculpt {
                        let s = sculptTiles?.get(tileKeyIn(tx + dx, ty + dy))
                        inputs.append(s.map(ObjectIdentifier.init))
                        if let s { keep.append(s) }
                    }
                    if hasCracks {
                        let c = color.tiles.get(tileKeyIn(tx + dx, ty + dy))
                        inputs.append(c.map(ObjectIdentifier.init))
                        if let c { keep.append(c) }
                    }
                }
            }
            if let cached = tiles[key], cached.inputs == inputs, cached.light == light, cached.viewTilt == viewTilt, cached.ferroKey == ck {
                out.set(key, cached.tile)
                continue
            }
            work.append((key, tile, m, f, fk, rf, scTile, rfr, inputs, keep))
        }
        // Each tile is lit from the surfaces alone (its own tiles and the heights around it): light the stale ones on every core.
        var litTiles = [Tile?](repeating: nil, count: work.count)
        litTiles.withUnsafeMutableBufferPointer { buf in
            nonisolated(unsafe) let buf = buf
            paintParallel(work.count) { i in
                let w = work[i]
                let (tx, ty) = tileCoord(w.key)
                let cd = w.tile.map { expandTile($0, 4) } ?? [UInt8](repeating: 0, count: TILE * TILE * 4)
                func heightTileAt(_ ntx: Int, _ nty: Int) -> [UInt8]? {
                    let nk = tileKeyIn(ntx, nty)
                    let ht = ch.height.tiles.get(nk)
                    let baseH = ht.map { expandTile($0, 1) }
                    if !hasCracks { return baseH }
                    let ct: [UInt8]? = ntx == tx && nty == ty ? cd : color.tiles.get(nk).map { expandTile($0, 4) }
                    return carveAgeCrackHeightTile(ct, baseH, ntx, nty, offset, age!, layerCount)
                }
                let hd = hasHeight ? heightTileAt(tx, ty) : nil
                let sculptAroundAt: ((Int, Int) -> [UInt8]?)? = hasSculpt ? { dx, dy in
                    sculptTiles?.get(tileKeyIn(tx + dx, ty + dy)).map { expandTile($0, 1) }
                } : nil
                let data = lightTile(cd, hd, { dx, dy in heightTileAt(tx + dx, ty + dy) }, w.material.map { expandTile($0, 4) }, light, w.film.map { expandTile($0, 4) }, viewTilt, (tx * TILE, ty * TILE), w.flock.map { expandTile($0, 4) }, w.reflection.map { expandTile($0, 1) }, w.reflection != nil ? env : nil, offset, w.sculpt.map { expandTile($0, 1) }, sculptAroundAt, w.refraction.map { expandTile($0, 1) }, w.refraction != nil ? refractionBackdrop : nil, activeEmitters)
                if w.tile == nil {
                    buf[i] = finishTile(data, 4, 0)
                } else {
                    buf[i] = Tile(data: data, uniform: nil)
                }
            }
        }
        for (i, w) in work.enumerated() {
            guard let litTile = litTiles[i] else {
                tiles[w.key] = nil
                continue
            }
            tiles[w.key] = (w.inputs, w.keep, w.reflection != nil ? env : nil, w.refraction != nil ? refractionBackdrop : nil, light, viewTilt, ck, litTile)
            out.set(w.key, litTile)
        }
        for key in Array(tiles.keys) where !keys.contains(key) { tiles[key] = nil }
        return TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
    }

    /// The ferrofluid lighting pass: carrier colour, gloss / metal material and (near magnets) spike
    /// heights blended into the thick relief, lit even when `light.relief` is 0; a thin film on the
    /// same layer still colours the lit tiles.
    private func litFerro(_ color: TiledSurface, _ ch: ThickChannels, _ light: PaintLighting, _ viewTilt: PaintViewTilt, _ ferro: FerroLayerInput, _ offset: LayerOffset = LayerOffset(x: 0, y: 0), _ emitters: [LightEmitter]? = nil) -> TiledSurface {
        let hasFerroSpikes = !ferro.magnets.isEmpty
        let hasLocalLights = (light.point != nil && (light.point?.intensity ?? 0) > 0) || !(emitters?.isEmpty ?? true)
        let emKey = !(emitters?.isEmpty ?? true) ? "|\(lightEmittersKey(emitters))" : ""
        let fk = "\(ferroCacheKey(ferro))\(hasLocalLights ? "|\(offset.x),\(offset.y)\(emKey)" : "")"
        var out = color.tiles
        var keys = OrderedMap<TileKey, Bool>()
        for k in color.tiles.keys { keys.set(k, true) }
        for k in ferro.surface.tiles.keys { keys.set(k, true) }
        // Tiles in key order: a cached tile, or the index of its work item (lit afterwards, on every core).
        var order: [(key: TileKey, cached: Tile?, work: Int?)] = []
        var work: [(key: TileKey, tile: Tile?, material: Tile?, ferro: Tile?, film: Tile?, inputs: [ObjectIdentifier?], keep: [Tile])] = []
        for (key, _) in keys {
            let tile = color.tiles.get(key)
            let (tx, ty) = tileCoord(key)
            func aroundH(_ dx: Int, _ dy: Int) -> Tile? { ch.height.tiles.get(tileKeyIn(tx + dx, ty + dy)) }
            func aroundF(_ dx: Int, _ dy: Int) -> Tile? { ferro.surface.tiles.get(tileKeyIn(tx + dx, ty + dy)) }
            let film = ch.film.tiles.get(key)
            var any = film != nil
            for dy in -1...1 where !any {
                for dx in -1...1 where !any {
                    if aroundH(dx, dy) != nil || aroundF(dx, dy) != nil { any = true }
                }
            }
            if !any { continue }
            let m = ch.material.tiles.get(key)
            let f = ferro.surface.tiles.get(key)
            if tile == nil && f == nil { continue }
            var inputs: [ObjectIdentifier?] = [tile.map(ObjectIdentifier.init), m.map(ObjectIdentifier.init), film.map(ObjectIdentifier.init)]
            for dy in -1...1 { for dx in -1...1 { inputs.append(aroundH(dx, dy).map(ObjectIdentifier.init)) } }
            for dy in -1...1 { for dx in -1...1 { inputs.append(aroundF(dx, dy).map(ObjectIdentifier.init)) } }
            // The tiles the identifiers stand for, held while the entry lives so an identifier can't be reused.
            var keep: [Tile] = [tile, m, film].compactMap { $0 }
            for dy in -1...1 { for dx in -1...1 { if let a = aroundH(dx, dy) { keep.append(a) }; if let a = aroundF(dx, dy) { keep.append(a) } } }
            if let cached = tiles[key], cached.inputs == inputs, cached.light == light, cached.viewTilt == viewTilt, cached.ferroKey == fk {
                order.append((key, cached.tile, nil))
                continue
            }
            order.append((key, nil, work.count))
            work.append((key, tile, m, f, film, inputs, keep))
        }
        // Each tile is lit from the surfaces and magnets alone (its own tiles and the heights around it): light the stale ones on every core (#824).
        func buildHeightTile(_ ntx: Int, _ nty: Int) -> [UInt8]? {
            let nkey = tileKeyIn(ntx, nty)
            let ht = ch.height.tiles.get(nkey)
            let ft = hasFerroSpikes ? ferro.surface.tiles.get(nkey) : nil
            if ht == nil && ft == nil { return nil }
            guard let ft else { return expandTile(ht!, 1) }
            var outH = ht.map { expandTile($0, 1) } ?? [UInt8](repeating: 0, count: TILE * TILE)
            let fData = expandTile(ft, 1)
            let ox = Double(ntx * TILE + ferro.offset.x) + 0.5
            let oy = Double(nty * TILE + ferro.offset.y) + 0.5
            var p = 0
            for py in 0..<TILE {
                let docY = oy + Double(py)
                for px in 0..<TILE {
                    let fb = Int(fData[p])
                    if fb != 0 {
                        let hs = ferroSpikeHeightAt(ox + Double(px), docY, fb, ferro.magnets, ferro.settings)
                        if hs > 0 { outH[p] = UInt8(Swift.min(255, Int(outH[p]) + hs)) }
                    }
                    p += 1
                }
            }
            return outH
        }
        var litTiles = [Tile?](repeating: nil, count: work.count)
        litTiles.withUnsafeMutableBufferPointer { buf in
            nonisolated(unsafe) let buf = buf
            paintParallel(work.count) { i in
                let w = work[i]
                let (tx, ty) = tileCoord(w.key)
                var cd = w.tile.map { expandTile($0, 4) } ?? [UInt8](repeating: 0, count: TILE * TILE * 4)
                var md = w.material.map { expandTile($0, 4) }
                if let f = w.ferro {
                    let fd = expandTile(f, 1)
                    var mBuf = md ?? [UInt8](repeating: 0, count: TILE * TILE * 4)
                    for p in 0..<fd.count {
                        let fb = Int(fd[p])
                        if fb == 0 { continue }
                        let i = p * 4
                        if Int(cd[i + 3]) < fb {
                            let a0 = Double(cd[i + 3]) / Double(fb)
                            cd[i] = JS.u8c(JS.round(Double(cd[i]) * a0 + Double(FERRO_CARRIER_RGB.0) * (1.0 - a0)))
                            cd[i + 1] = JS.u8c(JS.round(Double(cd[i + 1]) * a0 + Double(FERRO_CARRIER_RGB.1) * (1.0 - a0)))
                            cd[i + 2] = JS.u8c(JS.round(Double(cd[i + 2]) * a0 + Double(FERRO_CARRIER_RGB.2) * (1.0 - a0)))
                            cd[i + 3] = UInt8(fb)
                        }
                        let k = Double(fb) / 255.0
                        mBuf[i] = UInt8(Swift.max(Int(mBuf[i]), Int(JS.round(Double(FERRO_DEFAULT_GLOSS) * k))))
                        mBuf[i + 1] = UInt8(Swift.max(Int(mBuf[i + 1]), Int(JS.round(Double(FERRO_DEFAULT_METALLIC) * k))))
                        mBuf[i + 2] = UInt8(Swift.max(Int(mBuf[i + 2]), Int(JS.round(Double(FERRO_DEFAULT_RIM) * k))))
                        if mBuf[i + 3] == 0 { mBuf[i + 3] = 255 }
                    }
                    md = mBuf
                }
                let hd = buildHeightTile(tx, ty)
                let data = lightTile(cd, hd, { dx, dy in buildHeightTile(tx + dx, ty + dy) }, md, light, w.film.map { expandTile($0, 4) }, viewTilt, (tx * TILE, ty * TILE), nil, nil, nil, offset, nil, nil, nil, nil, emitters)
                buf[i] = Tile(data: data, uniform: nil)
            }
        }
        for o in order {
            if let t = o.cached {
                out.set(o.key, t)
                continue
            }
            let w = work[o.work!]
            let litTile = litTiles[o.work!]!
            tiles[o.key] = (w.inputs, w.keep, nil, nil, light, viewTilt, fk, litTile)
            out.set(o.key, litTile)
        }
        for key in Array(tiles.keys) where !keys.has(key) { tiles[key] = nil }
        return TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
    }
}

/// Bilinearly interpolated value noise on `[0, 1)` over `PixerateRandom.hash2`, bit-exact with TS `smoothNoise2`.
public func smoothNoise2(_ x: Double, _ y: Double, _ salt: Int) -> Double {
    let ix = Int(JS.floor(x))
    let iy = Int(JS.floor(y))
    let fx = x - Double(ix)
    let fy = y - Double(iy)
    let ux = fx * fx * (3 - 2 * fx)
    let uy = fy * fy * (3 - 2 * fy)
    let a = PixerateRandom.hash2(ix, iy, salt)
    let b = PixerateRandom.hash2(ix + 1, iy, salt)
    let c = PixerateRandom.hash2(ix, iy + 1, salt)
    let d = PixerateRandom.hash2(ix + 1, iy + 1, salt)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

/// Spatial thin-film thickness (nm, clamped `100..1000`) with domain-warped oil contours and edge meniscus.
public func oilContourNm(_ wx: Double, _ wy: Double, _ baseNm: Double, _ contour: Double, _ edgeFactor: Double) -> Double {
    guard contour > 0 else { return Swift.min(1000, Swift.max(100, baseNm)) }
    let sx = wx / 48
    let sy = wy / 48
    let qx = smoothNoise2(sx, sy, 0x51a1) * 2 - 1
    let qy = smoothNoise2(sx + 5.2, sy + 1.3, 0x51a2) * 2 - 1
    let wx2 = sx + qx * 1.15
    let wy2 = sy + qy * 1.15
    let n1 = smoothNoise2(wx2, wy2, 0x51a3) * 2 - 1
    let n2 = smoothNoise2(wx2 * 2.1 + 3.7, wy2 * 2.1 - 2.4, 0x51a4) * 2 - 1
    let swirl = n1 * 0.72 + n2 * 0.28
    let meniscus = (edgeFactor - 0.5) * 140
    return Swift.min(1000, Swift.max(100, baseNm + contour * (swirl * 360 + meniscus)))
}

/// Post-stroke oil-slick settle flux (`1 -> 0` with cubic ease-out); exact `+0` at/past `durationMs`.
public func oilSettleFlux(_ elapsedMs: Double, _ durationMs: Double) -> Double {
    guard durationMs > 0, elapsedMs < durationMs else { return 0 }
    let u = Swift.max(0, Swift.min(1, elapsedMs / durationMs))
    let r = 1 - u
    return r * r * r
}

/// Triangle-wave mirrors a shifted thickness back into `100..1000` nm.
public func foldFilmNm(_ nm: Double) -> Double {
    let x = (nm - 100) / 900
    let m = x - 2 * JS.floor(x / 2)
    let t = m <= 1 ? m : 2 - m
    return 100 + t * 900
}

/// Settling mask & timing for view-only oil-slick animation.
public struct FilmSettleData {
    public var mask: TiledSurface
    public var duration: Double
    public var contour: Double
}

/// View-only oil-slick settling frame matching `renderFilmSettleSurface` in `thick.ts`.
public func renderFilmSettleSurface(
    _ baseFilm: TiledSurface,
    _ mask: TiledSurface,
    _ offset: LayerOffset,
    _ contour: Double,
    _ flux: Double
) -> TiledSurface {
    guard flux > 0, !mask.tiles.isEmpty else { return baseFilm }
    var out = baseFilm.tiles
    let span = 0.45 + 0.55 * contour
    let drift = (1 - flux) * 2.2
    for (key, maskTile) in mask.tiles {
        guard let baseTile = baseFilm.tiles.get(key) else { continue }
        let (tx, ty) = tileCoord(key)
        var data = expandTile(baseTile, 4)
        let mData = expandTile(maskTile, 1)
        let ox = tx * TILE + offset.x
        let oy = ty * TILE + offset.y
        for y in 0..<TILE {
            for x in 0..<TILE {
                let p = y * TILE + x
                let i = p * 4
                let mv = mData[p]
                if mv == 0 || data[i + 3] == 0 { continue }
                let wx = Double(ox + x)
                let wy = Double(oy + y)
                let weight = Double(mv) / 255
                let fx = wx / 44 + drift
                let fy = wy / 44 - drift * 0.65
                let flow =
                    (smoothNoise2(fx, fy, 0x51b1) * 2 - 1) * 0.65 +
                    (smoothNoise2(fx * 1.9 - drift * 0.8, fy * 1.9 + drift * 0.5, 0x51b2) * 2 - 1) * 0.35
                let deltaNm = flux * weight * span * (180 + flow * 240)
                let baseNm = 100 + (Double(data[i]) / 255) * 900
                let nm = foldFilmNm(baseNm + deltaNm)
                data[i] = JS.u8c(JS.round(((nm - 100) / 900) * 255))
            }
        }
        if let finished = finishTile(data, 4, 0) { out.set(key, finished) } else { _ = out.delete(key) }
    }
    return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
}

/**
 * Live thin-film buffer (`FilmBuffer`) for a stroke: deposits or erases the 4-channel film map
 * (R thickness 100..1000 nm → 0..255, G IOR 1.2..2.0 → 0..255, B 0, A film amount 0..255) in
 * layer space and builds a `TiledSurface`.
 */
public final class FilmBuffer {
    private var tiles = OrderedMap<TileKey, ByteTile>()
    private let base: TiledSurface
    private let offset: LayerOffset
    private let mask: PaintSelection?
    /// Flocked velvet laid or erased by this stroke (it rides with the film: see `Flock.swift`).
    private var flockTiles = OrderedMap<TileKey, ByteTile>()
    /// The layer's flock channel before the stroke, when any.
    private let flockBase: TiledSurface?
    private var settleMaskTiles = OrderedMap<TileKey, ByteTile>()
    private var settleInfo: (duration: Double, contour: Double)?

    public init(_ base: TiledSurface, _ offset: LayerOffset = LayerOffset(x: 0, y: 0), _ mask: PaintSelection? = nil, _ flockBase: TiledSurface? = nil) {
        self.base = base
        self.offset = offset
        self.mask = mask
        self.flockBase = flockBase
    }

    private func flockTile(_ tx: Int, _ ty: Int, _ create: Bool) -> ByteTile? {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return nil }
        if let t = flockTiles.get(key) { return t }
        let b = flockBase?.tiles.get(key)
        if b == nil && !create { return nil }
        let t = ByteTile(b.map { expandTile($0, 4) } ?? [UInt8](repeating: 0, count: TILE * TILE * 4))
        flockTiles.set(key, t)
        return t
    }

    /**
     * Lays flocked velvet over `rect` with per-pixel coverage `cov` (0..1) scaled by `opacity` (0..1)
     * (`depositFlock`): the pile lies along the dab's `direction` (radians counter-clockwise, y up),
     * turned in patches by `flock.crush`.
     */
    public func depositFlock(_ rect: RasterRect, _ cov: [Float], _ opacity: Double, _ flock: FlockSettings, _ direction: Double) {
        if !(opacity > 0) { return }
        let pileByte = flockPileByte(flock)
        let off = offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let c = Swift.min(1, Double(cov[p]) * opacity * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - off.x, ly = wy - off.y
                guard let t = flockTile(lx >> 8, ly >> 8, true) else { continue }
                let (dx, dy) = flockDirection(direction, flock.crush, lx, ly)
                layFlockPixel(&t.data, ((ly & 255) * TILE + (lx & 255)) * 4, c, dx, dy, pileByte)
            }
        }
    }

    /// The flock channel with this stroke, or nil when the layer has none and the stroke laid none.
    public func flockSurface() -> TiledSurface? {
        if flockTiles.isEmpty { return flockBase }
        var out = flockBase?.tiles ?? OrderedMap<TileKey, Tile>()
        for (k, d) in flockTiles {
            if let t = finishTile(d.data, 4, 0) { out.set(k, t) } else { _ = out.delete(k) }
        }
        return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
    }

    public var changed: Bool { !tiles.isEmpty }

    /// A tile nothing keeps: writes past the surface range land here and are dropped (#852).
    private lazy var outside = ByteTile([UInt8](repeating: 0, count: TILE * TILE * 4))

    private func tile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outside }
        if let t = tiles.get(key) { return t }
        let t = ByteTile(base.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4))
        tiles.set(key, t)
        return t
    }

    private func maskAt(_ wx: Int, _ wy: Int) -> Double {
        guard let m = mask else { return 1 }
        return wx >= 0 && wy >= 0 && wx < m.width && wy < m.height ? Double(m.data[wy * m.width + wx]) / 255 : 0
    }

    private lazy var outsideMask = ByteTile([UInt8](repeating: 0, count: TILE * TILE))

    private func settleMaskTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsideMask }
        if let t = settleMaskTiles.get(key) { return t }
        let t = ByteTile([UInt8](repeating: 0, count: TILE * TILE))
        settleMaskTiles.set(key, t)
        return t
    }

    /// Deposits a dab's thin-film coat over `rect` (document pixels) with coverage `cov` and weight `opacity`.
    public func deposit(_ rect: RasterRect, _ cov: [Float], _ opacity: Double, _ pressure: Double, _ ir: IridescenceSettings) {
        if !(opacity > 0) { return }
        let pr = pressure.isFinite ? pressure : 0.5
        let baseNm = Swift.min(1000, Swift.max(100, ir.thickness * (1 + ir.pressureToThickness * (pr - 0.5) * 2)))
        let flatRVal = JS.round(((baseNm - 100) / 900) * 255)
        let gVal = JS.round(((ir.ior - 1.2) / 0.8) * 255)
        let hasContour = ir.contour > 0
        let hasSettle = ir.settle > 0
        if hasSettle { settleInfo = (ir.settle, ir.contour) }
        let off = offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let covVal = Double(cov[p])
                let c = Swift.min(1, covVal * opacity * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - off.x, ly = wy - off.y
                let tx = lx >> 8, ty = ly >> 8
                let t = tile(tx, ty)
                let localIdx = (ly & 255) * TILE + (lx & 255)
                let i = localIdx * 4
                let rVal = hasContour
                    ? JS.round(((oilContourNm(Double(wx), Double(wy), baseNm, ir.contour, covVal) - 100) / 900) * 255)
                    : flatRVal
                let a0 = Double(t.data[i + 3]) / 255
                let a1 = a0 + c * (1 - a0)
                let w = a1 > 0 ? c / a1 : 1
                t.data[i] = JS.u8c(JS.round(Double(t.data[i]) + (rVal - Double(t.data[i])) * w))
                t.data[i + 1] = JS.u8c(JS.round(Double(t.data[i + 1]) + (gVal - Double(t.data[i + 1])) * w))
                t.data[i + 3] = JS.u8c(JS.round(a1 * 255))
                if hasSettle {
                    let mt = settleMaskTile(tx, ty)
                    let mc = JS.u8c(JS.round(c * 255))
                    if mc > mt.data[localIdx] { mt.data[localIdx] = mc }
                }
            }
        }
    }

    /**
     * Lays glitter over `rect` with coverage `cov` scaled by `opacity` (`depositGlitter`): a pixel's
     * flake density rises toward `glitter.amount` and takes this brush's flake size and kind once this
     * stroke's flakes outnumber what was there. Touches only the B byte.
     */
    public func depositGlitter(_ rect: RasterRect, _ cov: [Float], _ opacity: Double, _ glitter: GlitterSettings) {
        if !(opacity > 0) || glitter.amount <= 0 { return }
        let kind = (glitterSizeIndex(glitter.size) << 5) | (glitter.holographic ? 128 : 0)
        let off = offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let c = Swift.min(1, Double(cov[p]) * opacity * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - off.x, ly = wy - off.y
                let t = tile(lx >> 8, ly >> 8)
                let i = ((ly & 255) * TILE + (lx & 255)) * 4 + 2
                let prev = Int(t.data[i]) & 31
                let next = Int(JS.round(glitter.amount * Swift.min(1, c * 1.5) * 31))
                if next > prev { t.data[i] = UInt8(kind | next) }
            }
        }
    }

    /// Lays what `brush` puts in this channel (iridescence, glitter, flock) over `rect` (`depositFor`); `direction` is the dab's direction of travel (radians CCW, y up), for flock.
    public func depositFor(_ brush: PaintBrush, _ rect: RasterRect, _ cov: [Float], _ opacity: Double, _ pressure: Double = 0.5, _ direction: Double = 0) {
        if let ir = brush.iridescence { deposit(rect, cov, opacity, pressure, ir) }
        if let g = brush.glitter { depositGlitter(rect, cov, opacity, g) }
        if let f = brush.flock { depositFlock(rect, cov, opacity, f, direction) }
    }

    /// Erases the thin-film coat over `rect` (document pixels) with coverage `cov` and weight `opacity`.
    public func erase(_ rect: RasterRect, _ cov: [Float], _ opacity: Double) {
        if !(opacity > 0) { return }
        let off = offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let wx = rect.x + xx, wy = rect.y + yy
                let c = Swift.min(1, Double(cov[p]) * opacity * maskAt(wx, wy))
                if !(c > 0) { continue }
                let lx = wx - off.x, ly = wy - off.y
                let key = tileKeyIn(lx >> 8, ly >> 8)
                let i = ((ly & 255) * TILE + (lx & 255)) * 4
                if flockBase != nil, let ft = flockTile(lx >> 8, ly >> 8, false) { eraseFlockPixel(&ft.data, i, c) }
                if !tiles.has(key) && !base.tiles.has(key) { continue }
                let t = tile(lx >> 8, ly >> 8)
                let a1 = JS.u8c(JS.round(Double(t.data[i + 3]) * (1 - c)))
                t.data[i + 3] = a1
                if a1 == 0 {
                    t.data[i] = 0
                    t.data[i + 1] = 0
                }
                // Glitter (B): lower the flake density, keep the flake size and kind.
                let g = Int(t.data[i + 2])
                if g != 0 {
                    let dens = Int(JS.round(Double(g & 31) * (1 - c)))
                    t.data[i + 2] = dens > 0 ? UInt8((g & ~31) | dens) : 0
                }
            }
        }
    }

    public func surface() -> TiledSurface {
        if tiles.isEmpty { return base }
        var out = base.tiles
        for (k, d) in tiles {
            if let t = finishTile(d.data, 4, 0) { out.set(k, t) } else { _ = out.delete(k) }
        }
        return TiledSurface(channels: 4, tiles: out, defaultValue: 0)
    }

    public func settleData() -> FilmSettleData? {
        guard let settleInfo, !settleMaskTiles.isEmpty else { return nil }
        var out = OrderedMap<TileKey, Tile>()
        for (k, d) in settleMaskTiles {
            if let t = finishTile(d.data, 1, 0) { out.set(k, t) }
        }
        if out.isEmpty { return nil }
        return FilmSettleData(mask: TiledSurface(channels: 1, tiles: out, defaultValue: 0), duration: settleInfo.duration, contour: settleInfo.contour)
    }
}

struct ThickStrokeInit {
    var brush: PaintBrush
    /// Where the colour goes (the session's live tiles).
    var target: PaintTileTarget
    /// The layer's channels before the stroke.
    var channels: ThickChannels
    /// Paint colour, sRGB 0..1.
    var color: [Double]
    var load: MixerLoad
    var seed: Int
    var copies: [StrokeCopy]
    var paint: PaintGradientSource?
    var effect: EffectPaintPixels?
    var paintPhase: Double = 0
}

private final class ThickCopyState {
    let walker: PenDabWalker
    let exchange: PaintExchange
    let smudge: SmudgeTip?
    /// Height patch carried by the knife.
    var carried: [Float]?
    var amount = 1.0
    var lastMarshmallowDist = -1e9
    init(walker: PenDabWalker, exchange: PaintExchange, smudge: SmudgeTip?) {
        self.walker = walker
        self.exchange = exchange
        self.smudge = smudge
    }
}

/// One impasto stroke: colour through the exchange, height and material into live channel tiles.
final class ThickStrokeDriver {
    var dabCount = 0
    let initValues: ThickStrokeInit
    private let smoother: PenSmoother
    private let gate: CopyGate
    /// Each copy's walker and tip, built when the copy first paints (a closed portal exit costs nothing).
    private var states: [ThickCopyState?]
    private let makeState: (Int) -> ThickCopyState
    private let medium: TileMedium
    private let copies: [StrokeCopy]
    private let sampler: PaintGradientSampler?
    private let tipTable: [PaintGradientSample]?
    private var height = OrderedMap<TileKey, ByteTile>()
    private var material = OrderedMap<TileKey, ByteTile>()
    private var reflection = OrderedMap<TileKey, ByteTile>()
    private var sculpt = OrderedMap<TileKey, ByteTile>()
    private var refraction = OrderedMap<TileKey, ByteTile>()
    private var puffStyle = OrderedMap<TileKey, ByteTile>()
    private let film: FilmBuffer?
    private let puff: PuffBuffer?
    private let instantPuff: Bool
    private let marshmallowInstant: Bool
    private let wax: PuffBuffer?
    private let waxSettingBytes: (Double, Double, Double)?
    private var paintColor = [0.0, 0.0, 0.0]
    private var centre = [0.0, 0.0, 0.0]
    private var lastRaw: PenPoint?
    private var lastFed: PenPoint?

    init(_ i: ThickStrokeInit) {
        initValues = i
        let b = i.brush
        smoother = PenSmoother(b.tip.smoothing, b.pressureSmoothing)
        copies = i.copies.isEmpty ? [IDENTITY_COPY] : i.copies
        let rates = exchangeRates(b.behavior.pickup, b.behavior.mix, 1, b.behavior.mixing)
        gate = CopyGate(copies)
        let copyList = copies
        let make: (Int) -> ThickCopyState = { k in
            ThickCopyState(
                walker: PenDabWalker(b, Int(Int32(truncatingIfNeeded: i.seed + k * 7919)), copyList[k].linear),
                exchange: PaintExchange(rates, i.load),
                smudge: b.impasto.tool == "knife" ? SmudgeTip(SmudgeSettings(strength: 0.85, length: 0.6 + 0.38 * b.impasto.drag, mixing: b.behavior.mixing), b.tip.size * 1.2) : nil
            )
        }
        states = [ThickCopyState?](repeating: nil, count: copies.count)
        for (k, c) in copies.enumerated() where c.from == 0 { states[k] = make(k) }
        makeState = make
        medium = TileMedium(i.target, blend: nil)
        film = b.iridescence != nil || b.glitter != nil || b.flock != nil ? FilmBuffer(i.channels.film, i.target.offset, i.target.selection, i.channels.flock) : nil
        marshmallowInstant = b.puff?.style == "marshmallow" && b.puff?.instant == true
        instantPuff = b.puff?.instant == true && !marshmallowInstant
        puff = b.puff != nil && !marshmallowInstant ? PuffBuffer(instantPuff ? emptyPuff() : (i.channels.puff ?? emptyPuff()), i.target.offset) : nil
        wax = b.encaustic != nil ? PuffBuffer(i.channels.wax ?? emptyWax(), i.target.offset) : nil
        waxSettingBytes = b.encaustic.map(waxBytes)
        let isTrowel = b.impasto.tool == "trowel"
        if var g = i.paint {
            if g.map.by == "across-tip" && !isTrowel { g.map = PaintGradientMapping(by: "distance", length: 300, repeat: "mirror") }
            sampler = PaintGradientSampler(g, seed: i.seed, phaseOffset: i.paintPhase)
        } else {
            sampler = nil
        }
        tipTable = sampler?.acrossTip == true && isTrowel ? sampler!.tipTable(64) : nil
    }

    /// What copy 0 carries after the dabs so far.
    var load: MixerLoad { state(0).exchange.load }

    private func state(_ k: Int) -> ThickCopyState {
        if let st = states[k] { return st }
        let st = makeState(k)
        states[k] = st
        return st
    }

    /// Opens copy `index` (a portal exit, #1011) at raw sample `from`.
    func openCopy(_ index: Int, _ from: Int) { gate.open(index, from) }

    /// Auto-puff (`puff.instant == true`) charge accumulated during this stroke, or nil.
    func instantPuffChannel() -> TiledSurface? {
        instantPuff ? puff?.surface() : nil
    }

    /// Settling thin-film animation metadata for `iridescence.settle > 0`, or nil.
    func filmSettleData() -> FilmSettleData? { film?.settleData() }

    /// The channels with the stroke so far.
    func channels() -> ThickChannels {
        var h = initValues.channels.height.tiles
        var m = initValues.channels.material.tiles
        for (k, d) in height { if let t = finishTile(d.data, 1, 0) { h.set(k, t) } else { _ = h.delete(k) } }
        for (k, d) in material { if let t = finishTile(d.data, 4, 0) { m.set(k, t) } else { _ = m.delete(k) } }
        var r = initValues.channels.reflection?.tiles ?? OrderedMap<TileKey, Tile>()
        for (k, d) in reflection { if let t = finishTile(d.data, 1, 0) { r.set(k, t) } else { _ = r.delete(k) } }
        var s = initValues.channels.sculpt?.tiles ?? OrderedMap<TileKey, Tile>()
        for (k, d) in sculpt { if let t = finishTile(d.data, 1, 0) { s.set(k, t) } else { _ = s.delete(k) } }
        var ps = initValues.channels.puffStyle?.tiles ?? OrderedMap<TileKey, Tile>()
        for (k, d) in puffStyle { if let t = finishTile(d.data, 1, 0) { ps.set(k, t) } else { _ = ps.delete(k) } }
        var refr = initValues.channels.refraction?.tiles ?? OrderedMap<TileKey, Tile>()
        for (k, d) in refraction { if let t = finishTile(d.data, 1, 0) { refr.set(k, t) } else { _ = refr.delete(k) } }
        return ThickChannels(height: TiledSurface(channels: 1, tiles: h, defaultValue: 0), material: TiledSurface(channels: 4, tiles: m, defaultValue: 0), film: film?.surface() ?? initValues.channels.film, puff: instantPuff ? initValues.channels.puff : (puff?.surface() ?? initValues.channels.puff), puffStyle: ps.isEmpty ? nil : TiledSurface(channels: 1, tiles: ps, defaultValue: 0), wax: wax?.surface() ?? initValues.channels.wax, flock: film?.flockSurface() ?? initValues.channels.flock, reflection: r.isEmpty ? nil : TiledSurface(channels: 1, tiles: r, defaultValue: 0), sculpt: s.isEmpty ? nil : TiledSurface(channels: 1, tiles: s, defaultValue: 0), refraction: refr.isEmpty ? nil : TiledSurface(channels: 1, tiles: refr, defaultValue: 0))
    }

    private lazy var outsideReflection = ByteTile([UInt8](repeating: 0, count: TILE * TILE))
    private lazy var outsideRefraction = ByteTile([UInt8](repeating: 0, count: TILE * TILE))

    private func reflectionTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsideReflection }
        if let t = reflection.get(key) { return t }
        let t = ByteTile(initValues.channels.reflection?.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE))
        reflection.set(key, t)
        return t
    }

    private func refractionTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsideRefraction }
        if let t = refraction.get(key) { return t }
        let t = ByteTile(initValues.channels.refraction?.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE))
        refraction.set(key, t)
        return t
    }

    private lazy var outsideSculpt = ByteTile([UInt8](repeating: 0, count: TILE * TILE))

    private func sculptTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsideSculpt }
        if let t = sculpt.get(key) { return t }
        let t = ByteTile(initValues.channels.sculpt?.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE))
        sculpt.set(key, t)
        return t
    }

    private lazy var outsidePuffStyle = ByteTile([UInt8](repeating: 0, count: TILE * TILE))

    private func puffStyleTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsidePuffStyle }
        if let t = puffStyle.get(key) { return t }
        let t = ByteTile(initValues.channels.puffStyle?.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE))
        puffStyle.set(key, t)
        return t
    }

    /// A tile nothing keeps: material writes past the surface range land here and are dropped (#852).
    private lazy var outsideMaterial = ByteTile([UInt8](repeating: 0, count: TILE * TILE * 4))

    private func heightTile(_ tx: Int, _ ty: Int, _ write: Bool) -> [UInt8]? {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return nil }
        if let t = height.get(key) { return t.data }
        let base = initValues.channels.height.tiles.get(key)
        if !write { return base?.data }
        let t = ByteTile(base?.data ?? [UInt8](repeating: 0, count: TILE * TILE))
        height.set(key, t)
        return t.data
    }

    private func materialTile(_ tx: Int, _ ty: Int) -> ByteTile {
        let key = tileKeyIn(tx, ty)
        if key < 0 { return outsideMaterial }
        if let t = material.get(key) { return t }
        let t = ByteTile(initValues.channels.material.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4))
        material.set(key, t)
        return t
    }

    private func getH(_ x: Int, _ y: Int) -> Double {
        guard let t = heightTile(x >> 8, y >> 8, false) else { return 0 }
        return Double(t[(y & 255) * TILE + (x & 255)])
    }

    private func setH(_ x: Int, _ y: Int, _ v: Double) {
        // Past the surface range there is no height tile: the value is dropped (#852).
        if !tileInRange(x >> 8, y >> 8) { return }
        _ = heightTile(x >> 8, y >> 8, true)
        height.get(tileKey(x >> 8, y >> 8))!.data[(y & 255) * TILE + (x & 255)] = JS.u8c(v)
    }

    func push(_ points: [PenPoint]) -> [RasterRect] {
        var rects: [RasterRect] = []
        for raw in points {
            lastRaw = raw
            let p = smoother.push(raw)
            lastFed = p
            let n = gate.samples
            gate.samples += 1
            for (k, c) in copies.enumerated() where gate.paints(k, n) {
                var dabs: [PenDab] = []
                state(k).walker.push(c.map(p), &dabs)
                applyDabs(k, dabs, &rects)
            }
        }
        return rects
    }

    func finish() -> [RasterRect] {
        var rects: [RasterRect] = []
        for (k, c) in copies.enumerated() where gate.started(k) {
            var dabs: [PenDab] = []
            if let raw = lastRaw, let fed = lastFed, raw.x != fed.x || raw.y != fed.y {
                var q = raw
                q.pressure = fed.pressure
                state(k).walker.push(c.map(q), &dabs)
            }
            state(k).walker.finish(&dabs)
            applyDabs(k, dabs, &rects)
        }
        return rects
    }

    private func applyDabs(_ copy: Int, _ dabs: [PenDab], _ rects: inout [RasterRect]) {
        for d in dabs {
            let rect = dabRect(d.dab, initValues.brush.tip.hardness)
            if rect.width <= 0 || rect.height <= 0 { continue }
            if let dirty = dab(copy, d, rect) { rects.append(dirty) }
            dabCount += 1
        }
    }

    private func dab(_ copy: Int, _ d: PenDab, _ rect: RasterRect) -> RasterRect? {
        let b = initValues.brush
        let im = b.impasto
        let st = state(copy)
        let nxs = JS.sin(d.direction)
        let nys = JS.cos(d.direction)
        let r = Swift.max(0.5, d.dab.radius)
        if marshmallowInstant {
            let stepDist = Swift.max(2.0, r * (0.48 - 0.16 * (b.puff?.foam ?? 0.5)))
            if d.travel - st.lastMarshmallowDist < stepDist { return nil }
            st.lastMarshmallowDist = d.travel
        }
        let n = rect.width * rect.height
        var tip = [Float](repeating: 0, count: n)
        var flat = d.dab
        flat.alpha = 1
        rasterizeDab(flat, b.tip.hardness, rect, &tip)
        if let sel = initValues.target.selection {
            var p = 0
            for yy in 0..<rect.height {
                for xx in 0..<rect.width {
                    let mx = rect.x + xx, my = rect.y + yy
                    if tip[p] > 0 { tip[p] = Float(Double(tip[p]) * (mx >= 0 && my >= 0 && mx < sel.width && my < sel.height ? Double(sel.data[my * sel.width + mx]) / 255 : 0)) }
                    p += 1
                }
            }
        }
        let off = initValues.target.offset
        let k = Swift.min(1, d.dab.alpha * d.dab.opacity * b.tip.opacity) * st.amount

        if im.tool == "knife" {
            st.smudge!.dab(medium, SmudgeDab(x: d.dab.x, y: d.dab.y, radius: d.dab.radius, opacity: k), rect, tip)
            knifeHeight(st, d, rect, tip, k, im.drag)
            paintMaterial(rect, tip, k * 0.6, im.gloss, im.metallic, im.rim, im.clarity)
            paintReflection(rect, tip, k * 0.6, im.reflection)
            paintSculpt(rect, tip, k * 0.6, im.sculpt)
            paintRefraction(rect, tip, k * 0.6, im.refraction)
            film?.depositFor(b, rect, tip, k * 0.6, d.pressure, d.direction)
            if let puff, let ps = b.puff {
                puff.deposit(rect, tip, k * 0.6, ps, dab: (d.dab.x, d.dab.y, d.dab.radius))
                paintPuffStyle(rect, tip, k * 0.6, ps.style == "marshmallow")
            }
            if let wax, let wb = waxSettingBytes { wax.depositBytes(rect, tip, k * 0.6, wb, dab: (d.dab.x, d.dab.y, d.dab.radius)) }
            return rect
        }
        let thick = im.thickness * (1 - 0.8 * im.thinner)
        // The paint runs out along the stroke (a knife carries none, so it never runs out).
        st.amount *= 1 - 0.06 * (1 - im.load)
        let ex = st.exchange
        var flow = 1.0
        let effect = initValues.effect
        if let effect {
            let px = Int(JS.floor(d.dab.x)), py = Int(JS.floor(d.dab.y))
            if effect.map != nil || (px >= 0 && py >= 0 && px < effect.width && py < effect.height) { centre = sampleEffectAt(effect, d.dab.x, d.dab.y, EffectDabPlace(d)).rgb }
            ex.setReservoirColor(centre[0], centre[1], centre[2])
        } else if let tipTable {
            let mid = tipTable[Int(JS.floor(Double(tipTable.count) * 0.5))]
            ex.setReservoirColor(mid.rgb[0], mid.rgb[1], mid.rgb[2])
        } else if let sampler {
            let g = sampler.dab(d.params)
            ex.setReservoirColor(g.rgb[0], g.rgb[1], g.rgb[2])
            flow = g.alpha
        }
        ex.pickUp(medium.sample(rect, tip))
        let total = ex.paint(&paintColor)
        ex.drain()
        if marshmallowInstant {
            return applyMarshmallowDab(d, k, flow, nxs, nys, r)
        }
        // Clear refractive paint (crystal, glass) carries little or no pigment of its own.
        let refrPigment = im.refraction >= 0.85 ? 0.0 : (1.0 - im.refraction) * (1.0 - im.refraction)
        let dep = Swift.min(1, total) * k * (1 - 0.5 * im.thinner) * flow * refrPigment
        let seed = initValues.seed
        if dep > 0 {
            let boost = im.tool == "roller" || im.tool == "gloop" || im.tool == "tube" || im.tool == "trowel" || im.tool == "prism" ? 1.6 : 1.1
            var cov = tip.map { $0 > 0 ? Float(Swift.min(1, Double($0) * boost)) : 0 }
            var field: [Float]? = nil
            if let effect {
                var f = [Float](repeating: 0, count: n * 3)
                effectDabField(effect, rect, &cov, centre, paintColor, &f, 0, d)
                field = f
            } else if let tipTable {
                var f = [Float](repeating: 0, count: n * 3)
                let last = Double(tipTable.count - 1)
                let lastIdx = tipTable.count - 1
                let pickBlend = b.behavior.mix * 0.35
                var p = 0
                for yy in 0..<rect.height {
                    for xx in 0..<rect.width {
                        defer { p += 1 }
                        if cov[p] <= 0 { continue }
                        let dx = rect.x + xx, dy = rect.y + yy
                        let lx = dx - off.x, ly = dy - off.y
                        let uRaw = ((Double(dx) + 0.5 - d.dab.x) * nxs + (Double(dy) + 0.5 - d.dab.y) * nys) / r
                        let uWarp = uRaw + (smoothNoise2(Double(lx) / 42.0, Double(ly) / 42.0, seed + 7) - 0.5) * 0.06
                        let pos = Swift.max(0.0, Swift.min(1.0, (uWarp + 1.0) * 0.5)) * last
                        let k0 = Int(JS.floor(pos))
                        let k1 = Swift.min(lastIdx, k0 + 1)
                        let bf = pos - Double(k0)
                        let s0 = tipTable[k0]
                        let s1 = tipTable[k1]
                        let sr = s0.rgb[0] + (s1.rgb[0] - s0.rgb[0]) * bf
                        let sg = s0.rgb[1] + (s1.rgb[1] - s0.rgb[1]) * bf
                        let sb = s0.rgb[2] + (s1.rgb[2] - s0.rgb[2]) * bf
                        let sa = s0.alpha + (s1.alpha - s0.alpha) * bf
                        cov[p] *= Float(sa)
                        f[p * 3] = Float(sr + (paintColor[0] - sr) * pickBlend)
                        f[p * 3 + 1] = Float(sg + (paintColor[1] - sg) * pickBlend)
                        f[p * 3 + 2] = Float(sb + (paintColor[2] - sb) * pickBlend)
                    }
                }
                field = f
            }
            medium.deposit(rect, cov, dep, paintColor, ex.paintPigment, field)
        }
        // Height.
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let c = Double(tip[p])
                if c <= 0 { continue }
                let dx = rect.x + xx, dy = rect.y + yy
                let lx = dx - off.x, ly = dy - off.y
                let u = ((Double(dx) + 0.5 - d.dab.x) * nxs + (Double(dy) + 0.5 - d.dab.y) * nys) / r
                let h0 = getH(lx, ly)
                var h = h0
                let full = 255 * thick * k
                switch im.tool {
                case "brush":
                    // Bristle ridges along the stroke: stripes across the tip, with a little noise.
                    let ridge = 0.6 + 0.4 * JS.sin(u * 9 + PixerateRandom.hash2(Int(JS.round(u * 6)), 3, seed) * 6.28) + 0.15 * (PixerateRandom.hash2(lx, ly, seed) - 0.5)
                    let target = full * c * ridge
                    h = Swift.max(h0 * (1 - 0.25 * c * im.drag), Swift.min(255, h0 * 0.35 + target))
                case "tube":
                    let dome = Swift.max(0, c).squareRoot()
                    h = Swift.max(h0, Swift.min(255, full * dome * 1.1))
                case "gloop":
                    let au = Swift.min(1, Swift.abs(u))
                    let dome = Swift.max(0, 1 - au * au).squareRoot()
                    h = Swift.max(h0, Swift.min(255, full * dome * (c > 0.2 ? 1 : c * 5)))
                case "prism":
                    let au = Swift.min(1, Swift.abs(u))
                    let facet = au < 0.14 ? 1.0 : Swift.max(0.0, (1.0 - au) / 0.86)
                    let rip = 1.0 + 0.06 * JS.sin((Double(lx) * nys - Double(ly) * nxs) * 0.22 + Double(seed))
                    let edge = c > 0.2 ? 1.0 : c * 5.0
                    h = Swift.max(h0, Swift.min(255, full * facet * rip * edge))
                case "roller":
                    let stipple = 0.75 + 0.5 * PixerateRandom.hash2(lx >> 1, ly >> 1, seed)
                    h = h0 + (Swift.min(255, full * 0.6 * stipple) - h0) * Swift.min(1, c * 1.5)
                case "trowel":
                    let absU = Swift.min(1.0, Swift.abs(u))
                    let pillow = Swift.max(0.0, 1.0 - 0.68 * absU * absU).squareRoot()
                    let fold = (smoothNoise2(Double(lx) / 28.0, Double(ly) / 28.0, seed + 55) - 0.5) * 0.2 + (smoothNoise2(Double(lx) / 11.0, Double(ly) / 11.0, seed + 91) - 0.5) * 0.06
                    let sideActive = smoothstep(-0.15, 0.45, u)
                    let lipWave = 0.55 + 0.9 * Swift.max(0.0, smoothNoise2(Double(lx) / 22.0, Double(ly) / 22.0, seed + 67) - 0.25)
                    let bellArg = (absU - 0.82) / 0.16
                    let bermBell = JS.exp(-(bellArg * bellArg)) * lipWave
                    let edge = smoothstep(0.0, 0.45, c)
                    let target = full * (0.5 * (0.64 + 0.36 * pillow) + fold + 0.24 * (0.14 + 0.86 * sideActive) * bermBell)
                    let scrapeRate = 0.45 * im.drag
                    let displaced = Swift.max(target, h0 * (1.0 - scrapeRate) + target * scrapeRate)
                    h = h0 + (Swift.min(255.0, displaced) - h0) * edge * 0.92
                default:
                    break
                }
                setH(lx, ly, JS.round(Swift.max(0, Swift.min(255, h))))
            }
        }
        paintMaterial(rect, tip, k, im.gloss * (1 - 0.3 * im.thinner), im.metallic, im.rim, im.clarity)
        paintReflection(rect, tip, k, im.reflection)
        paintSculpt(rect, tip, k, im.sculpt)
        paintRefraction(rect, tip, k, im.refraction)
        film?.depositFor(b, rect, tip, k, d.pressure, d.direction)
        if let puff, let ps = b.puff {
            puff.deposit(rect, tip, k, ps, dab: (d.dab.x, d.dab.y, d.dab.radius))
            paintPuffStyle(rect, tip, k, ps.style == "marshmallow")
        }
        if let wax, let wb = waxSettingBytes { wax.depositBytes(rect, tip, k, wb, dab: (d.dab.x, d.dab.y, d.dab.radius)) }
        return rect
    }

    private func applyMarshmallowDab(
        _ d: PenDab,
        _ k: Double,
        _ flow: Double,
        _ nxs: Double,
        _ nys: Double,
        _ r: Double
    ) -> RasterRect {
        let b = initValues.brush
        let im = b.impasto
        let ps = b.puff!
        let off = initValues.target.offset
        let seed = initValues.seed
        let sel = initValues.target.selection
        let expansion = ps.expansion
        let foam = ps.foam

        var spheres: [(x: Double, y: Double, r: Double, h: Double)] = []
        let jA = (PixerateRandom.hash2(d.index, 1, seed) - 0.5) * 0.22 * r
        let jB = (PixerateRandom.hash2(d.index, 2, seed) - 0.5) * 0.34 * r * foam
        let s0r = r * (0.85 + 0.55 * expansion) * (0.88 + 0.24 * PixerateRandom.hash2(d.index, 3, seed))
        let s0h = Swift.min(255.0, Swift.max(16.0, (170.0 + 85.0 * expansion) * Swift.min(1.0, 0.35 + 0.65 * d.pressure) * k))
        spheres.append((d.dab.x + nys * jA + nxs * jB, d.dab.y - nxs * jA + nys * jB, s0r, s0h))

        var side1 = 1.0
        if foam >= 0.25 {
            side1 = PixerateRandom.hash2(d.index, 4, seed) > 0.5 ? 1.0 : -1.0
            let off1 = r * (0.45 + 0.45 * PixerateRandom.hash2(d.index, 5, seed)) * side1
            let s1r = r * (0.6 + 0.5 * expansion) * (0.7 + 0.35 * PixerateRandom.hash2(d.index, 6, seed))
            let s1h = s0h * (0.72 + 0.22 * PixerateRandom.hash2(d.index, 7, seed))
            spheres.append((d.dab.x + nxs * off1, d.dab.y + nys * off1, s1r, s1h))
        }
        if foam >= 0.65 {
            let side2 = -side1
            let off2 = r * (0.4 + 0.45 * PixerateRandom.hash2(d.index, 8, seed)) * side2
            let s2r = r * (0.55 + 0.48 * expansion) * (0.65 + 0.35 * PixerateRandom.hash2(d.index, 9, seed))
            let s2h = s0h * (0.68 + 0.24 * PixerateRandom.hash2(d.index, 10, seed))
            spheres.append((d.dab.x + nxs * off2, d.dab.y + nys * off2, s2r, s2h))
        }

        var minX = Double.infinity
        var minY = Double.infinity
        var maxX = -Double.infinity
        var maxY = -Double.infinity
        for s in spheres {
            minX = Swift.min(minX, JS.floor(s.x - s.r))
            minY = Swift.min(minY, JS.floor(s.y - s.r))
            maxX = Swift.max(maxX, JS.ceil(s.x + s.r))
            maxY = Swift.max(maxY, JS.ceil(s.y + s.r))
        }
        let sphereRect = RasterRect(
            x: Int(minX),
            y: Int(minY),
            width: Swift.max(1, Int(maxX - minX)),
            height: Swift.max(1, Int(maxY - minY))
        )
        let count = sphereRect.width * sphereRect.height
        var cov = [Float](repeating: 0, count: count)
        var field = [Float](repeating: 0, count: count * 3)
        let kIntra = 12.0 + 18.0 * foam
        let pr = paintColor[0]
        let pg = paintColor[1]
        let pb = paintColor[2]
        let maxC = Swift.max(0.05, pr, pg, pb)
        let kClamped = Swift.min(1.0, k)

        var p = 0
        for yy in 0..<sphereRect.height {
            let dy = sphereRect.y + yy
            for xx in 0..<sphereRect.width {
                defer { p += 1 }
                let dx = sphereRect.x + xx
                let selMask: Double
                if let sel {
                    selMask = dx >= 0 && dy >= 0 && dx < sel.width && dy < sel.height ? Double(sel.data[dy * sel.width + dx]) / 255.0 : 0.0
                } else {
                    selMask = 1.0
                }
                if selMask <= 0 { continue }
                var ch = 0.0
                var top1 = 0.0
                var top2 = 0.0
                for s in spheres {
                    let sx = (Double(dx) + 0.5 - s.x) / Swift.max(0.5, s.r)
                    let sy = (Double(dy) + 0.5 - s.y) / Swift.max(0.5, s.r)
                    let u2 = sx * sx + sy * sy
                    if u2 >= 1 { continue }
                    let lobe = s.h * (1.0 - u2).squareRoot()
                    ch = ch == 0.0 ? lobe : puffSmax(ch, lobe, Swift.min(kIntra, Swift.min(ch, lobe) * 1.5))
                    if lobe > top1 {
                        top2 = top1
                        top1 = lobe
                    } else if lobe > top2 {
                        top2 = lobe
                    }
                }
                if ch <= 0.15 { continue }
                let lx = dx - off.x
                let ly = dy - off.y
                let h0 = getH(lx, ly)
                let lobeSeam = top2 > 2 ? smoothstep(5.0, 0.2, top1 - top2) * 0.42 : 0.0
                let stackSeam = h0 > 4 && ch > h0 * 0.7 ? smoothstep(14.0, 0.5, Swift.abs(ch - h0)) * 0.48 : 0.0
                let edgeCov = smoothstep(0.5, 16.0, ch) * selMask
                let kStack = Swift.min(6.0, Swift.min(h0, ch) * 0.8)
                let merged = h0 == 0.0 ? ch : puffSmax(h0, ch, kStack)
                setH(lx, ly, JS.round(Swift.max(0.0, Swift.min(255.0, h0 + (merged - h0) * selMask))))

                let mt = materialTile(lx >> 8, ly >> 8)
                let mi = ((ly & 255) * TILE + (lx & 255)) * 4
                let prevG = mt.data[mi + 3] == 0 ? 77.0 : Double(mt.data[mi])
                mt.data[mi] = JS.u8c(JS.round(prevG + (PUFF_MARSHMALLOW_GLOSS - prevG) * edgeCov))
                mt.data[mi + 1] = JS.u8c(JS.round(Double(mt.data[mi + 1]) * (1.0 - edgeCov)))
                mt.data[mi + 2] = 0
                mt.data[mi + 3] = Swift.max(mt.data[mi + 3], JS.u8c(JS.round(255.0 * edgeCov)))

                if im.sculpt > 0 {
                    let stTile = sculptTile(lx >> 8, ly >> 8)
                    let si = (ly & 255) * TILE + (lx & 255)
                    stTile.data[si] = JS.u8c(JS.round(Double(stTile.data[si]) + (im.sculpt * 255.0 - Double(stTile.data[si])) * edgeCov))
                }

                let seam = Swift.max(lobeSeam, stackSeam)
                let sssAmount = Swift.max(0.0, Swift.min(0.85, seam * 1.15 + (1.0 - Swift.min(1.0, ch / 120.0)) * 0.28))
                for c in 0..<3 {
                    let baseC = paintColor[c]
                    let crown = baseC + (1.0 - baseC) * 0.24
                    let sss = baseC * (0.62 + 0.28 * (baseC / maxC))
                    field[p * 3 + c] = Float(Swift.max(0.0, Swift.min(1.0, crown * (1.0 - sssAmount) + sss * sssAmount)))
                }
                cov[p] = Float(edgeCov * kClamped * flow)
            }
        }
        medium.deposit(sphereRect, cov, 1.0, paintColor, nil, field)
        return sphereRect
    }

    /// Marks the puff style under the tip (`thick.ts`): marshmallow sets the mask, porous clears it.
    private func paintPuffStyle(_ rect: RasterRect, _ tip: [Float], _ k: Double, _ marshmallow: Bool) {
        if !marshmallow && puffStyle.isEmpty && (initValues.channels.puffStyle?.tiles.isEmpty ?? true) { return }
        let off = initValues.target.offset
        let value: UInt8 = marshmallow ? 255 : 0
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                if Double(tip[p]) * k <= 0 { continue }
                let lx = rect.x + xx - off.x, ly = rect.y + yy - off.y
                let t = puffStyleTile(lx >> 8, ly >> 8)
                t.data[(ly & 255) * TILE + (lx & 255)] = value
            }
        }
    }

    /// The knife: flattens the relief under it and carries some of it along.
    private func knifeHeight(_ st: ThickCopyState, _ d: PenDab, _ rect: RasterRect, _ tip: [Float], _ k: Double, _ drag: Double) {
        let off = initValues.target.offset
        let w = rect.width
        let n = w * rect.height
        var cur = [Float](repeating: 0, count: n)
        var p = 0
        for yy in 0..<rect.height { for xx in 0..<w { cur[p] = Float(getH(rect.x + xx - off.x, rect.y + yy - off.y)); p += 1 } }
        let carried = st.carried.flatMap { $0.count == n ? $0 : nil }
        var next = [Float](repeating: 0, count: n)
        p = 0
        for yy in 0..<rect.height {
            for xx in 0..<w {
                defer { p += 1 }
                let c = Double(tip[p]) * k
                if c <= 0 {
                    next[p] = cur[p]
                    continue
                }
                let flat = Double(cur[p]) * (1 - 0.85 * c)
                let laid = carried.map { Double($0[p]) * drag * c } ?? 0
                let v = Swift.max(flat, Swift.min(255, flat * 0.5 + laid))
                next[p] = Float(v)
                setH(rect.x + xx - off.x, rect.y + yy - off.y, JS.round(v))
            }
        }
        var pick = [Float](repeating: 0, count: n)
        for q in 0..<n { pick[q] = Float(Swift.max(0, Double(cur[q]) - Double(next[q])) + (carried.map { Double($0[q]) * (1 - drag) * 0.5 } ?? 0)) }
        st.carried = pick
    }

    /// Material: R gloss, G metallic, B rim (0..255), A opacity for clarity (255 solid .. 1 clearest; 0 is no material).
    private func paintMaterial(_ rect: RasterRect, _ tip: [Float], _ k: Double, _ gloss: Double, _ metal: Double, _ rim: Double, _ clarity: Double) {
        let opacity = 255 - clarity * 254
        let off = initValues.target.offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let c = Swift.min(1, Double(tip[p]) * k)
                if c <= 0 { continue }
                let lx = rect.x + xx - off.x, ly = rect.y + yy - off.y
                let t = materialTile(lx >> 8, ly >> 8)
                let i = ((ly & 255) * TILE + (lx & 255)) * 4
                let t0 = Double(t.data[i]), t1 = Double(t.data[i + 1]), t2 = Double(t.data[i + 2])
                t.data[i] = JS.u8c(JS.round(t0 + (gloss * 255 - t0) * c))
                t.data[i + 1] = JS.u8c(JS.round(t1 + (metal * 255 - t1) * c))
                t.data[i + 2] = JS.u8c(JS.round(t2 + (rim * 255 - t2) * c))
                let a = t.data[i + 3] != 0 ? Double(t.data[i + 3]) : 255
                t.data[i + 3] = JS.u8c(Swift.max(1, JS.round(a + (opacity - a) * c)))
            }
        }
    }

    private func paintReflection(_ rect: RasterRect, _ tip: [Float], _ k: Double, _ refl: Double) {
        if refl <= 0 && reflection.isEmpty && (initValues.channels.reflection?.tiles.isEmpty ?? true) { return }
        let off = initValues.target.offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let c = Swift.min(1, Double(tip[p]) * k)
                if c <= 0 { continue }
                let lx = rect.x + xx - off.x, ly = rect.y + yy - off.y
                let t = reflectionTile(lx >> 8, ly >> 8)
                let i = (ly & 255) * TILE + (lx & 255)
                t.data[i] = JS.u8c(JS.round(Double(t.data[i]) + (refl * 255.0 - Double(t.data[i])) * c))
            }
        }
    }

    private func paintRefraction(_ rect: RasterRect, _ tip: [Float], _ k: Double, _ refr: Double) {
        if refr <= 0 && refraction.isEmpty && (initValues.channels.refraction?.tiles.isEmpty ?? true) { return }
        let off = initValues.target.offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let c = Swift.min(1, Double(tip[p]) * k)
                if c <= 0 { continue }
                let lx = rect.x + xx - off.x, ly = rect.y + yy - off.y
                let t = refractionTile(lx >> 8, ly >> 8)
                let i = (ly & 255) * TILE + (lx & 255)
                t.data[i] = JS.u8c(JS.round(Double(t.data[i]) + (refr * 255.0 - Double(t.data[i])) * c))
            }
        }
    }

    private func paintSculpt(_ rect: RasterRect, _ tip: [Float], _ k: Double, _ val: Double) {
        if val <= 0 { return }
        let off = initValues.target.offset
        var p = 0
        for yy in 0..<rect.height {
            for xx in 0..<rect.width {
                defer { p += 1 }
                let c = Swift.min(1.0, Double(tip[p]) * k * 1.4)
                if c <= 0 { continue }
                let lx = rect.x + xx - off.x, ly = rect.y + yy - off.y
                let t = sculptTile(lx >> 8, ly >> 8)
                let i = (ly & 255) * TILE + (lx & 255)
                t.data[i] = JS.u8c(JS.round(Double(t.data[i]) + (val * 255.0 - Double(t.data[i])) * c))
            }
        }
    }
}

/// Height and thin-film statistics of a layer's relief (for tools).
func reliefInfo(_ ch: ThickChannels) -> (bounds: RasterRect?, maxHeight: Int, tiles: Int) {
    var mx = 0
    for (_, t) in ch.height.tiles {
        if let u = t.uniform { mx = Swift.max(mx, Int(u & 255)) } else { for v in t.data where Int(v) > mx { mx = Int(v) } }
    }
    return (
        bounds: unionRectOpt(ch.height.bounds, ch.film.bounds),
        maxHeight: mx,
        tiles: ch.height.tiles.isEmpty ? ch.film.tiles.count : ch.height.tiles.count
    )
}

/// Channels → saved form (`{ rect, height, material, film?, puff?, puffStyle?, wax?, flock?, reflection?, sculpt?, refraction? }`, PNG data URLs), or nil when there is no relief, film, puff, puff style, wax, flock, reflection, sculpt or refraction.
func thickToJSON(_ ch: ThickChannels) -> JSONValue? {
    guard let b = unionRectOpt(unionRectOpt(unionRectOpt(unionRectOpt(unionRectOpt(unionRectOpt(unionRectOpt(unionRectOpt(ch.height.bounds, ch.film.bounds), ch.puff?.bounds), ch.wax?.bounds), ch.flock?.bounds), ch.reflection?.bounds), ch.sculpt?.bounds), ch.refraction?.bounds), ch.puffStyle?.bounds) else { return nil }
    var out: JSONObject = [
        "rect": b.json,
        "height": .string(pngDataUrl(b.width, b.height, readRegion(ch.height, b), 1)),
        "material": .string(pngDataUrl(b.width, b.height, readRegion(ch.material, b), 4)),
    ]
    if ch.film.bounds != nil {
        out["film"] = .string(pngDataUrl(b.width, b.height, readRegion(ch.film, b), 4))
    }
    if let puff = ch.puff, puff.bounds != nil {
        out["puff"] = .string(pngDataUrl(b.width, b.height, readRegion(puff, b), 4))
    }
    if let puffStyle = ch.puffStyle, puffStyle.bounds != nil {
        out["puffStyle"] = .string(pngDataUrl(b.width, b.height, readRegion(puffStyle, b), 1))
    }
    if let wax = ch.wax, wax.bounds != nil {
        out["wax"] = .string(pngDataUrl(b.width, b.height, readRegion(wax, b), 4))
    }
    if let flock = ch.flock, flock.bounds != nil {
        out["flock"] = .string(pngDataUrl(b.width, b.height, readRegion(flock, b), 4))
    }
    if let reflection = ch.reflection, reflection.bounds != nil {
        out["reflection"] = .string(pngDataUrl(b.width, b.height, readRegion(reflection, b), 1))
    }
    if let sculpt = ch.sculpt, sculpt.bounds != nil {
        out["sculpt"] = .string(pngDataUrl(b.width, b.height, readRegion(sculpt, b), 1))
    }
    if let refraction = ch.refraction, refraction.bounds != nil {
        out["refraction"] = .string(pngDataUrl(b.width, b.height, readRegion(refraction, b), 1))
    }
    return .object(out)
}

/// `Number(v)` of a saved value (ToNumber): null 0, booleans 0 / 1, strings and arrays through their text, objects NaN.
func jsToNumber(_ v: JSONValue) -> Double {
    switch v {
    case .null: return 0
    case .bool(let b): return b ? 1 : 0
    case .number(let n): return n
    case .string(let s): return s.jsToNumber
    case .array: return jsTemplate(v).jsToNumber
    case .object: return .nan
    }
}

/// One coordinate of a saved channel's `rect` as `surfaceFromPixels(…, rect.x, rect.y)` uses it
/// unchecked: where it starts (`Number(x)`) and where `x + width` ends (a string, array or object
/// concatenates: `"1" + 2` is `"12"`). A missing coordinate is the parameter's default, 0.
private func savedCoordinate(_ v: JSONValue?, _ size: Int) -> (start: Double, end: Double) {
    guard let v else { return (0, Double(size)) }
    switch v {
    case .string, .array, .object: return (jsToNumber(v), (jsTemplate(v) + jsText(Double(size))).jsToNumber)
    default:
        let n = jsToNumber(v)
        return (n, n + Double(size))
    }
}

/// `subarray`'s relative index: truncated toward zero (NaN 0), counted from the end when negative, clamped to `count`.
private func relativeIndex(_ v: Double, _ count: Int) -> Int {
    let t = v.isNaN ? 0 : v.rounded(.towardZero)
    if t < 0 { return Int(Swift.max(Double(count) + t, 0)) }
    return Int(Swift.min(t, Double(count)))
}

/**
 * `surfaceFromPixels(pixels, channels, rect.x, rect.y)` with a saved channel's `rect` read as the
 * TS core reads it, unchecked (`writeRegion` in doubles): a missing or `null` coordinate is 0, a
 * boolean 0 or 1, a fractional one writes at the offsets typed-array `set` truncates to, a string
 * concatenates, and NaN writes nothing. Throws "offset is out of bounds" where `set` would.
 */
func surfaceAtSavedRect(_ rect: JSONValue?, width w: Int, height h: Int, data: [UInt8], channels ch: Int) throws -> TiledSurface {
    let r = rect?.objectValue
    let (x, xEnd) = savedCoordinate(r?["x"], w)
    let (y, yEnd) = savedCoordinate(r?["y"], h)
    return try surfaceAtCoordinates(x: x, xEnd: xEnd, y: y, yEnd: yEnd, width: w, height: h, data: data, channels: ch)
}

/// `surfaceFromSavedPixels(pixels, ch, x, y)` in doubles (`writeRegion`), with `rect.x + width` given as `xEnd`; throws `SurfaceRangeError` past the surface range.
func surfaceAtCoordinates(x: Double, xEnd: Double, y: Double, yEnd: Double, width w: Int, height h: Int, data: [UInt8], channels ch: Int) throws -> TiledSurface {
    let surface = emptySurface(ch, 0)
    if w <= 0 || h <= 0 { return surface }
    // `surfaceFromSavedPixels`: a rect past the surface range is refused, not written at another tile (#852).
    try checkSurfaceRange(x: x, xEnd: xEnd, y: y, yEnd: yEnd)
    let T = Double(TILE)
    let tx0 = JS.floor(x / T), ty0 = JS.floor(y / T)
    let tx1 = JS.floor((xEnd - 1) / T), ty1 = JS.floor((yEnd - 1) / T)
    let draft = SurfaceDraft(surface)
    let tilePixels = TILE * TILE
    var ty = ty0
    while ty <= ty1 {
        var tx = tx0
        while tx <= tx1 {
            let ox = tx * T, oy = ty * T
            let x0 = JS.max(x, ox), y0 = JS.max(y, oy)
            let x1 = JS.min(xEnd, ox + T), y1 = JS.min(yEnd, oy + T)
            let full = x0 == ox && y0 == oy && x1 == ox + T && y1 == oy + T
            // In the surface range (checked above), so the key is exact.
            let key = tileKey(Int(tx), Int(ty))
            let buf = full ? TileBuffer([UInt8](repeating: 0, count: tilePixels * ch)) : draft.tile(key: key)
            let span = (x1 - x0) * Double(ch)
            var yy = y0
            while yy < y1 {
                let s = ((yy - y) * Double(w) + (x0 - x)) * Double(ch)
                let d = ((yy - oy) * T + (x0 - ox)) * Double(ch)
                let begin = relativeIndex(s, data.count)
                let end = relativeIndex(s + span, data.count)
                let count = Swift.max(end - begin, 0)
                let offset = d.isNaN ? 0 : d.rounded(.towardZero)
                if offset < 0 || Double(count) + offset > Double(buf.data.count) { throw PaintEditorError("offset is out of bounds") }
                let o = Int(offset)
                for k in 0 ..< count { buf.data[o + k] = data[begin + k] }
                yy += 1
            }
            if full { draft.replace(key: key, buf.data) }
            tx += 1
        }
        ty += 1
    }
    return draft.commit()
}

/// Saved form → channels (`thickFromJSON`); throws a sentence when it cannot be read.
func thickFromJSON(_ raw: JSONValue) throws -> ThickChannels {
    guard let r = raw.objectValue, jsTruthy(r["rect"]),
          let heightUrl = r["height"]?.stringValue, let materialUrl = r["material"]?.stringValue
    else { throw PaintEditorError("not saved thick-paint channels") }
    func decode(_ url: String, _ gray: Bool) throws -> DecodedPng {
        guard let parsed = parseDataUrl(url) else { throw PaintEditorError("a channel is not a PNG data URL") }
        return try decodePng(parsed.bytes, keepGray: gray)
    }
    let h = try decode(heightUrl, true)
    let m = try decode(materialUrl, false)
    let hd = h.channels == 1 ? h.data : (0..<(h.width * h.height)).map { h.data[$0 * 4] }
    var film = emptySurface(4, 0)
    if let filmUrl = r["film"]?.stringValue {
        let f = try decode(filmUrl, false)
        film = try surfaceAtSavedRect(r["rect"], width: f.width, height: f.height, data: f.data, channels: 4)
    }
    var puff: TiledSurface? = nil
    if let puffUrl = r["puff"]?.stringValue {
        let p = try decode(puffUrl, false)
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: p.data, channels: 4)
        if !surface.tiles.isEmpty { puff = surface }
    }
    var wax: TiledSurface? = nil
    if let waxUrl = r["wax"]?.stringValue {
        let p = try decode(waxUrl, false)
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: p.data, channels: 4)
        if !surface.tiles.isEmpty { wax = surface }
    }
    var flock: TiledSurface? = nil
    if let flockUrl = r["flock"]?.stringValue {
        let p = try decode(flockUrl, false)
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: p.data, channels: 4)
        if !surface.tiles.isEmpty { flock = surface }
    }
    var reflection: TiledSurface? = nil
    if let reflUrl = r["reflection"]?.stringValue {
        let p = try decode(reflUrl, true)
        let rd = p.channels == 1 ? p.data : (0..<(p.width * p.height)).map { p.data[$0 * 4] }
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: rd, channels: 1)
        if !surface.tiles.isEmpty { reflection = surface }
    }
    var sculpt: TiledSurface? = nil
    if let sculptUrl = r["sculpt"]?.stringValue {
        let p = try decode(sculptUrl, true)
        let sd = p.channels == 1 ? p.data : (0..<(p.width * p.height)).map { p.data[$0 * 4] }
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: sd, channels: 1)
        if !surface.tiles.isEmpty { sculpt = surface }
    }
    var refraction: TiledSurface? = nil
    if let refrUrl = r["refraction"]?.stringValue {
        let p = try decode(refrUrl, true)
        let rd = p.channels == 1 ? p.data : (0..<(p.width * p.height)).map { p.data[$0 * 4] }
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: rd, channels: 1)
        if !surface.tiles.isEmpty { refraction = surface }
    }
    var puffStyle: TiledSurface? = nil
    if let puffStyleUrl = r["puffStyle"]?.stringValue {
        let p = try decode(puffStyleUrl, true)
        let sd = p.channels == 1 ? p.data : (0..<(p.width * p.height)).map { p.data[$0 * 4] }
        let surface = try surfaceAtSavedRect(r["rect"], width: p.width, height: p.height, data: sd, channels: 1)
        if !surface.tiles.isEmpty { puffStyle = surface }
    }
    return ThickChannels(
        height: try surfaceAtSavedRect(r["rect"], width: h.width, height: h.height, data: hd, channels: 1),
        material: try surfaceAtSavedRect(r["rect"], width: m.width, height: m.height, data: m.data, channels: 4),
        film: film,
        puff: puff,
        puffStyle: puffStyle,
        wax: wax,
        flock: flock,
        reflection: reflection,
        sculpt: sculpt,
        refraction: refraction
    )
}

/// How far a bead's surface faces the viewer (0 edge-on .. 1 facing), from the height around a pixel.
private func facing(_ h: [UInt8], _ x: Int, _ y: Int) -> Double {
    func at(_ xx: Int, _ yy: Int) -> Double { Double(h[Swift.min(TILE - 1, Swift.max(0, yy)) * TILE + Swift.min(TILE - 1, Swift.max(0, xx))]) }
    let k = 7.0 / 255
    let dx = ((at(x + 1, y) - at(x - 1, y)) / 2) * k
    let dy = ((at(x, y + 1) - at(x, y - 1)) / 2) * k
    return 1 / JS.hypot(dx, dy, 1)
}

/// Whether a material tile has clear paint (opacity between 1 and 254).
private func clearMaterial(_ m: Tile?) -> Bool {
    guard let m else { return false }
    if let u = m.uniform { return (u & 255) > 0 && (u & 255) < 255 }
    var i = 3
    while i < m.data.count {
        if m.data[i] > 0 && m.data[i] < 255 { return true }
        i += 4
    }
    return false
}

/// Glow, rim and clarity over a layer's (lit) colour, tile by tile, computed afresh (`LightCache.glow` keeps the tiles between frames).
func glowSurface(_ color: TiledSurface, _ light: TiledSurface?, _ thick: ThickChannels?) -> TiledSurface {
    LightCache().glow(color, light, thick)
}

/**
 * A layer's glow and spill between frames (`LightCache` in `paint-editor/light.ts`), cached by the
 * identity of their inputs: a glowed tile is kept while its colour, light, material and height
 * tiles are the same objects, and the spill while the colour and light surfaces and the spill
 * settings are. Without it every frame of a lit layer shaded all its lit tiles and blurred its
 * whole spill again, whether or not anything had changed.
 */
final class LightCache {
    private struct GlowTile {
        let color: Tile
        let light: Tile?
        let material: Tile?
        let height: Tile?
        let tile: Tile
    }

    private var tiles: [TileKey: GlowTile] = [:]
    private var glowed: (color: TiledSurface, light: TiledSurface?, material: TiledSurface?, height: TiledSurface?, surface: TiledSurface)?
    private var spilled: (color: TiledSurface, light: TiledSurface, spill: LightSpill, surface: TiledSurface?)?

    /// Glow, rim and clarity over a layer's (lit) colour. Tiles with no light and no clear thick paint are the colour tiles themselves.
    func glow(_ color: TiledSurface, _ light: TiledSurface?, _ thick: ThickChannels?) -> TiledSurface {
        if (light?.tiles.isEmpty ?? true) && !(thick.map { $0.material.tiles.values.contains(where: clearMaterial) } ?? false) { return color }
        // The same surfaces as last time give the same tiles: the surface itself, so the compositor sees no change.
        if let g = glowed, g.color === color, g.light === light, g.material === thick?.material, g.height === thick?.height { return g.surface }
        var out = color.tiles
        var seen = Set<TileKey>()
        var work: [(key: TileKey, color: Tile, light: Tile?, material: Tile?, height: Tile?)] = []
        for (key, tile) in color.tiles {
            let l = light?.tiles.get(key)
            let m = thick?.material.tiles.get(key)
            let h = thick?.height.tiles.get(key)
            if l == nil && !clearMaterial(m) { continue }
            seen.insert(key)
            if let c = tiles[key], c.color === tile, c.light === l, c.material === m, c.height === h {
                out.set(key, c.tile)
                continue
            }
            work.append((key, tile, l, m, h))
        }
        // Each tile reads only its own inputs: shade them on every core.
        var shaded = [Tile?](repeating: nil, count: work.count)
        shaded.withUnsafeMutableBufferPointer { buf in
            nonisolated(unsafe) let buf = buf
            paintParallel(work.count) { i in buf[i] = glowTile(work[i].color, work[i].light, work[i].material, work[i].height) }
        }
        for (i, w) in work.enumerated() {
            let t = shaded[i]!
            tiles[w.key] = GlowTile(color: w.color, light: w.light, material: w.material, height: w.height, tile: t)
            out.set(w.key, t)
        }
        if tiles.count != seen.count { tiles = tiles.filter { seen.contains($0.key) } }
        let surface = TiledSurface(channels: 4, tiles: out, defaultValue: color.defaultValue)
        glowed = (color, light, thick?.material, thick?.height, surface)
        return surface
    }

    /**
     * The layer's spill (layer space, RGBA for Linear Dodge (Add)): `light × colour` blurred by
     * `radius` px at a reduced resolution, times `strength`; nil without light or spill.
     */
    func spill(_ color: TiledSurface, _ light: TiledSurface?, _ spill: LightSpill) -> TiledSurface? {
        guard let light else { return nil }
        if let s = spilled, s.color === color, s.light === light, s.spill == spill { return s.surface }
        let surface = computeSpill(color, light, spill)
        spilled = (color, light, spill, surface)
        return surface
    }
}

/// One tile's glow, rim and clarity (the body of `LightCache.glow`'s loop).
private func glowTile(_ tile: Tile, _ l: Tile?, _ m: Tile?, _ h: Tile?) -> Tile {
    let ld = l?.data, md = m?.data, hd = h?.data
    var d = tile.data
    var i = 0
    for y in 0..<TILE {
        for x in 0..<TILE {
            defer { i += 1 }
            let j = i * 4
            if d[j + 3] == 0 { continue }
            let rim = md.map { Double($0[j + 2]) / 255 } ?? 0
            let opacity = md.flatMap { $0[j + 3] != 0 ? Double($0[j + 3]) : nil } ?? 255
            let f = (rim > 0 || opacity < 255) && hd != nil ? facing(hd!, x, y) : 1
            let g = ld != nil && ld![i] != 0 ? (Double(ld![i]) / 255) * (1 - rim + rim * 2 * JS.pow(1 - f, 3)) : 0
            if g > 0 {
                for ch in 0..<3 { d[j + ch] = JS.u8c(JS.round(colourFromLinear(Swift.min(1, colourToLinear(Double(d[j + ch]) / 255) * (1 + GLOW * g))) * 255)) }
            }
            // Clarity: the middle of a bead (facing the viewer) turns clear; its edges stay solid.
            if opacity < 255 { d[j + 3] = JS.u8c(JS.round(Double(d[j + 3]) * (1 - ((255 - opacity) / 254) * f))) }
        }
    }
    return Tile(data: d, uniform: nil)
}
