import Foundation
import PixerateCore
import PixerateRaster

/**
 * Paper regions (`paint/paper-regions.ts`): parts of the sheet with other properties than the rest
 * of it. Wax rubbed on in patches, gesso brushed on in bands, glue in specks, a patchwork of sized
 * and unsized paper. Each region is a generated pattern (a seed, never a bitmap) and the values it
 * sets inside it: absorption, permeability and roughness for wet media, grain depth for dry media,
 * and optionally a colour the paper takes there.
 *
 * Regions apply in order, each blending its values over what is beneath by its coverage at that
 * point, so a later region covers an earlier one. They are in document pixels, moved by the
 * paper's `offset` like the grain. Masks are quantized to 1/65536, and every operation is the TS
 * one in its order, in doubles, so masks and blends are bit-identical with the TS core.
 */

public let PAPER_REGION_PATTERNS = ["patches", "bands", "speckle"]

/// Regions a paper holds at most.
public let MAX_PAPER_REGIONS = 4

/// The properties a region can set.
public let PAPER_REGION_PROPERTIES = ["absorption", "permeability", "roughness", "depth"]

public struct PaperRegion: Equatable, Sendable {
    /// `patches` (soft blobs), `bands` (brushed strokes across the sheet) or `speckle` (scattered dots).
    public var pattern: String
    /// Pattern seed: another seed gives other patches of the same kind.
    public var seed: Int
    /// Feature size in document pixels: a patch's or band's width, a speck's spacing (8..4096).
    public var scale: Double
    /// About how much of the sheet the region covers, 0..1.
    public var coverage: Double
    /// How soft its edges are, 0 (crisp) .. 1 (feathered).
    public var softness: Double
    /// Bands only: the direction the strokes run, degrees clockwise from horizontal (0..180).
    public var angle: Double
    public var absorption: Double?
    public var permeability: Double?
    public var roughness: Double?
    public var depth: Double?
    /// The paper's colour inside the region #rrggbb.
    public var color: String?

    public init(pattern: String = "patches", seed: Int = 1, scale: Double = 192, coverage: Double = 0.4, softness: Double = 0.25, angle: Double = 0, absorption: Double? = nil, permeability: Double? = nil, roughness: Double? = nil, depth: Double? = nil, color: String? = nil) {
        self.pattern = pattern
        self.seed = seed
        self.scale = scale
        self.coverage = coverage
        self.softness = softness
        self.angle = angle
        self.absorption = absorption
        self.permeability = permeability
        self.roughness = roughness
        self.depth = depth
        self.color = color
    }

    /// A property by name (`PAPER_REGION_PROPERTIES`, or `color` as set or not).
    public func value(_ property: String) -> Double? {
        switch property {
        case "absorption": absorption
        case "permeability": permeability
        case "roughness": roughness
        case "depth": depth
        default: nil
        }
    }

    /// The region as JSON, in the TS key order.
    public var json: JSONObject {
        var o: JSONObject = [
            "pattern": .string(pattern), "seed": .number(Double(seed)), "scale": .number(scale), "coverage": .number(coverage),
            "softness": .number(softness), "angle": .number(angle),
        ]
        if let absorption { o["absorption"] = .number(absorption) }
        if let permeability { o["permeability"] = .number(permeability) }
        if let roughness { o["roughness"] = .number(roughness) }
        if let depth { o["depth"] = .number(depth) }
        if let color { o["color"] = .string(color) }
        return o
    }
}

/// Defaults for a region's pattern fields.
public let DEFAULT_PAPER_REGION = PaperRegion()

/// A region with every field in range, or nil when it sets nothing.
public func normalizePaperRegion(_ raw: JSONValue?) -> PaperRegion? {
    guard let r = raw?.objectValue else { return nil }
    let d = DEFAULT_PAPER_REGION
    var angle = rangeValue(r["angle"], -3600, 3600, d.angle)
    angle = (angle.truncatingRemainder(dividingBy: 180) + 180).truncatingRemainder(dividingBy: 180)
    var out = PaperRegion(
        pattern: r["pattern"]?.stringValue.flatMap { PAPER_REGION_PATTERNS.contains($0) ? $0 : nil } ?? d.pattern,
        seed: r["seed"]?.finite.map { Int(JS.round(abs($0)).truncatingRemainder(dividingBy: 2147483647)) } ?? d.seed,
        scale: rangeValue(r["scale"], 8, 4096, d.scale),
        coverage: r["coverage"]?.finite.map { Swift.min(1, Swift.max(0, $0)) } ?? d.coverage,
        softness: r["softness"]?.finite.map { Swift.min(1, Swift.max(0, $0)) } ?? d.softness,
        angle: angle
    )
    var sets = false
    func unit(_ k: String) -> Double? {
        guard let v = r[k]?.finite else { return nil }
        sets = true
        return Swift.min(1, Swift.max(0, v))
    }
    out.absorption = unit("absorption")
    out.permeability = unit("permeability")
    out.roughness = unit("roughness")
    out.depth = unit("depth")
    if let c = r["color"]?.stringValue, isHexColor(c) {
        out.color = c.lowercased()
        sets = true
    }
    return sets ? out : nil
}

/// Up to `MAX_PAPER_REGIONS` regions, in order; ones that set nothing are dropped.
public func normalizePaperRegions(_ raw: JSONValue?) -> [PaperRegion] {
    guard let list = raw?.arrayValue else { return [] }
    var out: [PaperRegion] = []
    for r in list {
        if let n = normalizePaperRegion(r) { out.append(n) }
        if out.count == MAX_PAPER_REGIONS { break }
    }
    return out
}

// MARK: - Masks

/// Value noise at (x, y) in lattice units, 0..1, smoothstep between hashed lattice points.
@inline(__always) private func valueNoise(_ x: Double, _ y: Double, _ salt: Int) -> Double {
    let x0 = JS.floor(x)
    let y0 = JS.floor(y)
    let fx = x - x0
    let fy = y - y0
    let sx = fx * fx * (3 - 2 * fx)
    let sy = fy * fy * (3 - 2 * fy)
    let ix = Int(x0), iy = Int(y0)
    let a = PixerateRandom.hash2(ix, iy, salt)
    let b = PixerateRandom.hash2(ix + 1, iy, salt)
    let c = PixerateRandom.hash2(ix, iy + 1, salt)
    let d = PixerateRandom.hash2(ix + 1, iy + 1, salt)
    let top = a + (b - a) * sx
    let bot = c + (d - c) * sx
    return top + (bot - top) * sy
}

/// Three octaves of value noise, 0..1.
@inline(__always) private func fbm(_ x: Double, _ y: Double, _ salt: Int) -> Double {
    (valueNoise(x, y, salt) * 4 + valueNoise(x * 2, y * 2, salt + 7919) * 2 + valueNoise(x * 4, y * 4, salt + 15838)) / 7
}

/// The fbm level that about `coverage` of the sheet lies above (index i is coverage i / 10).
private let FBM_LEVELS: [Double] = [1, 0.684, 0.6249, 0.5791, 0.5384, 0.4998, 0.4608, 0.4199, 0.3741, 0.3148, 0]

private func levelFor(_ coverage: Double) -> Double {
    let t = Swift.min(1, Swift.max(0, coverage)) * 10
    let i = Swift.min(9, Int(JS.floor(t)))
    let f = t - Double(i)
    return FBM_LEVELS[i] + (FBM_LEVELS[i + 1] - FBM_LEVELS[i]) * f
}

@inline(__always) private func smoothstep(_ e0: Double, _ e1: Double, _ v: Double) -> Double {
    let t = Swift.min(1, Swift.max(0, (v - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)
}

@inline(__always) private func quantize(_ v: Double) -> Double { JS.round(Swift.min(1, Swift.max(0, v)) * 65536) / 65536 }

/// How much of `region` lies at document point (x, y) (offset already removed), 0..1.
public func paperRegionMask(_ region: PaperRegion, _ x: Double, _ y: Double) -> Double {
    let s = region.scale
    let salt = Int(Int32(truncatingIfNeeded: region.seed &* 31 &+ 17))
    if region.coverage <= 0 { return 0 }
    if region.coverage >= 1 { return 1 }
    if region.pattern == "speckle" {
        // One speck per cell of side `scale`, present with probability `coverage`, at a random spot.
        let u = x / s
        let v = y / s
        let cx = Int(JS.floor(u))
        let cy = Int(JS.floor(v))
        var best = 0.0
        for j in -1...1 {
            for i in -1...1 {
                let gx = cx + i
                let gy = cy + j
                if PixerateRandom.hash2(gx, gy, salt) >= region.coverage { continue }
                let px = Double(gx) + 0.2 + 0.6 * PixerateRandom.hash2(gx, gy, salt + 1)
                let py = Double(gy) + 0.2 + 0.6 * PixerateRandom.hash2(gx, gy, salt + 2)
                let rad = 0.15 + 0.2 * PixerateRandom.hash2(gx, gy, salt + 3)
                let dx = u - px
                let dy = v - py
                let dist = (dx * dx + dy * dy).squareRoot()
                let soft = 0.02 + 0.3 * region.softness * rad
                let m = 1 - smoothstep(rad - soft, rad + soft, dist)
                if m > best { best = m }
            }
        }
        return quantize(best)
    }
    let n: Double
    if region.pattern == "bands" {
        // Strokes along `angle`: noise stretched 6× along the stroke, with a slow wobble across it.
        let a = (region.angle * Double.pi) / 180
        let ca = JS.cos(a)
        let sa = JS.sin(a)
        let along = (x * ca + y * sa) / s
        let across = (-x * sa + y * ca) / s
        let wobble = (valueNoise(along / 3, across / 3, salt + 101) - 0.5) * 0.8
        n = fbm(along / 6, across + wobble, salt)
    } else {
        n = fbm(x / s, y / s, salt)
    }
    let level = levelFor(region.coverage)
    let soft = 0.004 + 0.08 * region.softness
    return quantize(smoothstep(level - soft, level + soft, n))
}

/// `a` to `b` by `m`, exact at both ends (so a fully covered point takes the region's value).
@inline(__always) func paperMix(_ a: Double, _ b: Double, _ m: Double) -> Double { a * (1 - m) + b * m }

/// A paper's values at one point.
public struct PaperPointValues: Equatable, Sendable {
    public var absorption: Double
    public var permeability: Double
    public var roughness: Double
    public var depth: Double
    /// sRGB bytes (blended, not rounded).
    public var color: [Double]
}

/// A paper's regions, ready to evaluate. `empty` when there are none, so callers can skip per-point work entirely.
public struct PaperRegionField: Sendable {
    public let regions: [PaperRegion]
    public let empty: Bool
    let absorption: Double
    let permeability: Double
    let roughness: Double
    let depthBase: Double
    private let ox: Double
    private let oy: Double
    private let colors: [[Double]?]
    private let baseColor: [Double]

    public init(_ paper: PaperSettings) {
        regions = paper.regions ?? []
        empty = regions.isEmpty
        absorption = paper.absorption
        permeability = paper.permeability
        roughness = paper.roughness
        depthBase = paper.depth
        ox = Double(paper.offset?.x ?? 0)
        oy = Double(paper.offset?.y ?? 0)
        colors = regions.map { r in r.color.map { hexToRgb8($0).map(Double.init) } }
        baseColor = hexToRgb8(paper.color).map(Double.init)
    }

    /// Each region's mask at document point (x, y), in order.
    public func masks(_ x: Double, _ y: Double) -> [Double] {
        let px = x - ox, py = y - oy
        return regions.map { paperRegionMask($0, px, py) }
    }

    /// Whether any region sets `property` (`PAPER_REGION_PROPERTIES` or `color`).
    public func sets(_ property: String) -> Bool {
        regions.contains { property == "color" ? $0.color != nil : $0.value(property) != nil }
    }

    /// Absorption, permeability and roughness at document point (x, y).
    public func wet(_ x: Double, _ y: Double) -> WetPaper {
        var a = absorption, p = permeability, r = roughness
        let px = x - ox, py = y - oy
        for g in regions {
            if g.absorption == nil && g.permeability == nil && g.roughness == nil { continue }
            let m = paperRegionMask(g, px, py)
            if m <= 0 { continue }
            if let v = g.absorption { a = paperMix(a, v, m) }
            if let v = g.permeability { p = paperMix(p, v, m) }
            if let v = g.roughness { r = paperMix(r, v, m) }
        }
        return WetPaper(absorption: a, permeability: p, roughness: r)
    }

    /// Grain depth at document point (x, y): only the regions that set it are evaluated.
    public func depth(_ x: Double, _ y: Double) -> Double {
        var d = depthBase
        let px = x - ox, py = y - oy
        for r in regions {
            guard let v = r.depth else { continue }
            let m = paperRegionMask(r, px, py)
            if m > 0 { d = paperMix(d, v, m) }
        }
        return d
    }

    /// The paper's values at document point (x, y).
    public func at(_ x: Double, _ y: Double) -> PaperPointValues {
        var out = PaperPointValues(absorption: absorption, permeability: permeability, roughness: roughness, depth: depthBase, color: baseColor)
        if empty { return out }
        let px = x - ox, py = y - oy
        for (i, r) in regions.enumerated() {
            let m = paperRegionMask(r, px, py)
            if m <= 0 { continue }
            if let v = r.absorption { out.absorption = paperMix(out.absorption, v, m) }
            if let v = r.permeability { out.permeability = paperMix(out.permeability, v, m) }
            if let v = r.roughness { out.roughness = paperMix(out.roughness, v, m) }
            if let v = r.depth { out.depth = paperMix(out.depth, v, m) }
            if let c = colors[i] { for k in 0..<3 { out.color[k] = paperMix(out.color[k], c[k], m) } }
        }
        return out
    }
}
