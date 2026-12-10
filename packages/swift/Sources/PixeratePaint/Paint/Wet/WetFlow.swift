import Foundation
import PixerateCore
import PixerateRaster

/**
 * Flow maps (`paint/wet/flow.ts`): a push on the water at every cell (cells per step², like tilt),
 * from a few generated patterns, each computed with + − × ÷ only so it is the same everywhere.
 */

/// A flow map: a vector per document pixel, in cells per step² at strength 1.
public typealias WetFlowField = (Double, Double) -> (Double, Double)

public let WET_FLOW_KINDS = ["none", "linear", "swirl", "radial", "turbulent"]

/// A flow map as settings (saved with the document).
public struct WetFlowSpec: Equatable, Sendable {
    public var kind: String
    /// 0..1: how hard it pushes.
    public var strength: Double
    /// `linear`: direction in degrees clockwise from canvas down.
    public var angle: Double
    /// `swirl` / `radial`: centre in document pixels (default the canvas centre).
    public var center: (x: Double, y: Double)?
    /// `swirl`: true turns clockwise.
    public var clockwise: Bool
    /// `turbulent`: eddy size in pixels (8..1024).
    public var scale: Double
    public var seed: Int

    public static func == (a: WetFlowSpec, b: WetFlowSpec) -> Bool {
        a.kind == b.kind && a.strength == b.strength && a.angle == b.angle && a.center?.x == b.center?.x && a.center?.y == b.center?.y && a.clockwise == b.clockwise && a.scale == b.scale && a.seed == b.seed
    }

    public var json: JSONValue {
        var o: JSONObject = ["kind": .string(kind), "strength": .number(strength), "angle": .number(angle)]
        if let c = center { o["center"] = pointJSON(c.x, c.y) }
        o["clockwise"] = .bool(clockwise)
        o["scale"] = .number(scale)
        o["seed"] = .number(Double(seed))
        return .object(o)
    }
}

public let DEFAULT_FLOW = WetFlowSpec(kind: "none", strength: 0.5, angle: 0, center: nil, clockwise: true, scale: 120, seed: 1)

/// Acceleration of a flow map at strength 1, cells per step².
private let FLOW_ACCEL = 0.01

/// sin and cos of an angle in radians, by range reduction and Taylor series (deterministic).
func dsincos(_ a: Double) -> (Double, Double) {
    let twoPi = 6.283185307179586
    var x = a - JS.round(a / twoPi) * twoPi
    let q = JS.round(x / (twoPi / 4))
    x -= q * (twoPi / 4)
    let x2 = x * x
    var s = x, c = 1.0, ts = x, tc = 1.0
    for i in 1..<12 {
        let di = Double(i)
        ts *= -x2 / ((2 * di) * (2 * di + 1))
        tc *= -x2 / ((2 * di - 1) * (2 * di))
        s += ts
        c += tc
    }
    let qi = Int(q)
    switch ((qi % 4) + 4) % 4 {
    case 0: return (s, c)
    case 1: return (c, -s)
    case 2: return (-s, -c)
    default: return (-c, s)
    }
}

private func flowHash(_ x: Int, _ y: Int, _ seed: Int) -> Double {
    let xi = Int32(truncatingIfNeeded: x), yi = Int32(truncatingIfNeeded: y), si = Int32(truncatingIfNeeded: seed)
    var h = (xi &* 374761393) &+ (yi &* 668265263) &+ (si &* 1442695041)
    h = (h ^ Int32(bitPattern: UInt32(bitPattern: h) >> 13)) &* 1274126177
    h ^= Int32(bitPattern: UInt32(bitPattern: h) >> 16)
    return Double(UInt32(bitPattern: h)) / 4294967296
}

private func valueNoise(_ x: Double, _ y: Double, _ seed: Int) -> Double {
    let x0 = JS.floor(x), y0 = JS.floor(y)
    let fx = x - x0, fy = y - y0
    let sx = fx * fx * (3 - 2 * fx)
    let sy = fy * fy * (3 - 2 * fy)
    let ix = Int(x0), iy = Int(y0)
    let a = flowHash(ix, iy, seed)
    let b = flowHash(ix + 1, iy, seed)
    let c = flowHash(ix, iy + 1, seed)
    let d = flowHash(ix + 1, iy + 1, seed)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

/// Settings with every field in range.
public func normalizeFlow(_ raw: JSONObject = [:], _ base: WetFlowSpec = DEFAULT_FLOW) -> WetFlowSpec {
    func num(_ k: String, _ d: Double) -> Double { raw[k]?.numberValue.flatMap { $0.isFinite ? $0 : nil } ?? d }
    let kind = raw["kind"]?.stringValue.flatMap { WET_FLOW_KINDS.contains($0) ? $0 : nil } ?? base.kind
    var center = base.center
    if let c = raw["center"]?.objectValue, let x = c["x"]?.numberValue, let y = c["y"]?.numberValue, x.isFinite, y.isFinite { center = (x, y) }
    let angle = (num("angle", base.angle).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
    let seed = Int(Swift.abs(JS.round(num("seed", Double(base.seed)))).truncatingRemainder(dividingBy: 2147483647))
    return WetFlowSpec(
        kind: kind,
        strength: Swift.min(1, Swift.max(0, num("strength", base.strength))),
        angle: angle,
        center: center,
        clockwise: raw["clockwise"]?.boolValue ?? base.clockwise,
        scale: Swift.min(1024, Swift.max(8, num("scale", base.scale))),
        seed: seed
    )
}

/// The flow field of a spec on a canvas, or nil for `none` (strength is applied by the world).
public func flowField(_ spec: WetFlowSpec, _ width: Int, _ height: Int) -> WetFlowField? {
    let k = FLOW_ACCEL
    let cx = spec.center?.x ?? Double(width) / 2
    let cy = spec.center?.y ?? Double(height) / 2
    let r0 = Double(Swift.max(width, height)) / 2
    switch spec.kind {
    case "linear":
        let (s, c) = dsincos((spec.angle * Double.pi) / 180)
        let v = (-s * k, c * k)
        return { _, _ in v }
    case "swirl":
        let sign = spec.clockwise ? 1.0 : -1.0
        return { x, y in ((-(y - cy) / r0) * k * sign, ((x - cx) / r0) * k * sign) }
    case "radial":
        return { x, y in (((x - cx) / r0) * k, ((y - cy) / r0) * k) }
    case "turbulent":
        let sc = spec.scale
        let e = 0.5
        let seed = spec.seed
        return { x, y in
            let u = x / sc
            let v = y / sc
            let dndy = (valueNoise(u, v + e / sc, seed) - valueNoise(u, v - e / sc, seed)) * sc
            let dndx = (valueNoise(u + e / sc, v, seed) - valueNoise(u - e / sc, v, seed)) * sc
            return (dndy * k * 0.5, -dndx * k * 0.5)
        }
    default:
        return nil
    }
}

/// Terrain kinds (#962, `WET_TERRAIN_KINDS` in `flow.ts`): a ground's large-scale height whose
/// downhill pushes the water like a local tilt.
public let WET_TERRAIN_KINDS = ["basin", "dome", "ridges", "hills"]

/// A terrain as settings (saved with a surface).
public struct WetTerrainSpec: Equatable, Sendable {
    public var kind: String
    /// 0..1: how steep it is (1 pushes about as hard as a 25° tilt where it is steepest).
    public var depth: Double
    /// `ridges`: ridge spacing; `hills`: hill size; in pixels (16..2048).
    public var scale: Double
    /// `ridges`: the direction they run across, degrees clockwise from canvas down.
    public var angle: Double
    /// `hills`: pattern seed.
    public var seed: Int

    public var json: JSONValue {
        ["kind": .string(kind), "depth": .number(depth), "scale": .number(scale), "angle": .number(angle), "seed": .number(Double(seed))]
    }
}

public let DEFAULT_TERRAIN = WetTerrainSpec(kind: "basin", depth: 0.5, scale: 160, angle: 0, seed: 1)

/// Terrain settings with every field in range; missing fields come from `base`.
public func normalizeTerrain(_ raw: JSONObject = [:], _ base: WetTerrainSpec = DEFAULT_TERRAIN) -> WetTerrainSpec {
    func num(_ k: String, _ d: Double) -> Double { raw[k]?.numberValue.flatMap { $0.isFinite ? $0 : nil } ?? d }
    let kind = raw["kind"]?.stringValue.flatMap { WET_TERRAIN_KINDS.contains($0) ? $0 : nil } ?? base.kind
    let angle = (num("angle", base.angle).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
    let seed = Int(Swift.abs(JS.round(num("seed", Double(base.seed))))) % 2147483647
    return WetTerrainSpec(kind: kind, depth: Swift.min(1, Swift.max(0, num("depth", base.depth))), scale: Swift.min(2048, Swift.max(16, num("scale", base.scale))), angle: angle, seed: seed)
}

/// The push of a terrain's downhill on a canvas (cells per step²), or nil when it is flat (`terrainField` in `flow.ts`).
public func terrainField(_ spec: WetTerrainSpec, _ width: Int, _ height: Int) -> WetFlowField? {
    let k = FLOW_ACCEL * spec.depth
    if k == 0 { return nil }
    let cx = Double(width) / 2
    let cy = Double(height) / 2
    let r0 = Double(Swift.max(width, height)) / 2
    switch spec.kind {
    case "basin":
        return { x, y in ((-(x - cx) / r0) * k, (-(y - cy) / r0) * k) }
    case "dome":
        return { x, y in (((x - cx) / r0) * k, ((y - cy) / r0) * k) }
    case "ridges":
        let (s, c) = dsincos((spec.angle * Double.pi) / 180)
        let dx = -s
        let dy = c
        let w = (2 * Double.pi) / spec.scale
        return { x, y in
            let (_, cs) = dsincos((x * dx + y * dy) * w)
            return (-cs * dx * k, -cs * dy * k)
        }
    case "hills":
        let sc = spec.scale
        let e = 0.5
        let seed = spec.seed
        return { x, y in
            let u = x / sc
            let v = y / sc
            let dndx = (valueNoise(u + e / sc, v, seed) - valueNoise(u - e / sc, v, seed)) * sc
            let dndy = (valueNoise(u, v + e / sc, seed) - valueNoise(u, v - e / sc, seed)) * sc
            return (-dndx * k * 0.5, -dndy * k * 0.5)
        }
    default:
        return nil
    }
}

/// How far a terrain at depth 1 raises or lowers the paper height wet paint reads, lowest to highest (#962).
public let TERRAIN_HEIGHT_GAIN = 0.6

/// A terrain's height, 0 (lowest) .. 1 (highest), whose downhill is `terrainField`'s push (`terrainHeight` in `flow.ts`).
public func terrainHeight(_ spec: WetTerrainSpec, _ width: Int, _ height: Int) -> ((Double, Double) -> Double)? {
    if spec.depth == 0 { return nil }
    let cx = Double(width) / 2
    let cy = Double(height) / 2
    let r0 = Double(Swift.max(width, height)) / 2
    let bowl: (Double, Double) -> Double = { x, y in
        let dx = (x - cx) / r0
        let dy = (y - cy) / r0
        return Swift.min(1, dx * dx + dy * dy)
    }
    switch spec.kind {
    case "basin":
        return bowl
    case "dome":
        return { x, y in 1 - bowl(x, y) }
    case "ridges":
        let (s, c) = dsincos((spec.angle * Double.pi) / 180)
        let dx = -s
        let dy = c
        let w = (2 * Double.pi) / spec.scale
        return { x, y in
            let (sn, _) = dsincos((x * dx + y * dy) * w)
            return 0.5 + 0.5 * sn
        }
    case "hills":
        let sc = spec.scale
        let seed = spec.seed
        return { x, y in valueNoise(x / sc, y / sc, seed) }
    default:
        return nil
    }
}

/// `paperHeight` with a terrain's height added (`withTerrainHeight` in `flow.ts`); unchanged when flat.
public func withTerrainHeight(_ paperHeight: @escaping (Double, Double) -> Double, _ spec: WetTerrainSpec?, _ width: Int, _ height: Int) -> (Double, Double) -> Double {
    guard let spec, let t = terrainHeight(spec, width, height) else { return paperHeight }
    let k = TERRAIN_HEIGHT_GAIN * spec.depth
    return { x, y in paperHeight(x, y) + k * (t(x, y) - 0.5) }
}

/// A magnet as wet paint feels it (#963): its position, polarity strength (-1..1) and radius (px).
public struct WetMagnetPull: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var strength: Double
    public var radius: Double
    public init(x: Double, y: Double, strength: Double, radius: Double) {
        self.x = x; self.y = y; self.strength = strength; self.radius = radius
    }
}

/// The pull of magnets on ordinary wet pigment (#963): towards each magnet when `magnetism` is above 0,
/// away when below, falling to nothing at twice the magnet's radius; either pole attracts. nil when nothing pulls
/// (`magnetField` in `flow.ts`).
public func magnetField(_ magnets: [WetMagnetPull], _ magnetism: Double) -> WetFlowField? {
    let pulls = magnets.filter { $0.strength != 0 && $0.radius > 0 }.map { m in
        (x: m.x, y: m.y, k: 2 * FLOW_ACCEL * magnetism * abs(m.strength), reach: 2 * m.radius)
    }
    if magnetism == 0 || pulls.isEmpty { return nil }
    return { x, y in
        var vx = 0.0
        var vy = 0.0
        for m in pulls {
            let dx = m.x - x
            let dy = m.y - y
            let d = (dx * dx + dy * dy).squareRoot()
            if d >= m.reach || d < 0.5 { continue }
            let u = 1 - d / m.reach
            let f = (m.k * u * u) / d
            vx += dx * f
            vy += dy * f
        }
        return (vx, vy)
    }
}

/// A gravity well as wet paint feels it (#840): a drawn path (px), its signed pull (`mass` -1..1, below 0
/// pushes paint away), how far it reaches (px) and how much of the tilt it cancels within its reach (`override` 0..1).
public struct WetGravityPull: Equatable, Sendable {
    public var points: [(x: Double, y: Double)]
    public var mass: Double
    public var reach: Double
    public var override: Double
    public init(points: [(x: Double, y: Double)], mass: Double, reach: Double, override: Double) {
        self.points = points; self.mass = mass; self.reach = reach; self.override = override
    }
    public static func == (a: WetGravityPull, b: WetGravityPull) -> Bool {
        a.mass == b.mass && a.reach == b.reach && a.override == b.override && a.points.count == b.points.count && zip(a.points, b.points).allSatisfy { $0.x == $1.x && $0.y == $1.y }
    }
}

/// The pull of gravity wells on wet paint (#840, `gravityField` in `flow.ts`): towards the nearest point of
/// each well's path (away for a negative mass), `2 · FLOW_ACCEL · |mass|` at the path falling to nothing at
/// `reach` px. Within a well's reach the tilt (`tilt`, cells per step²) is cancelled by up to `override` times
/// the same falloff, the strongest well's share. nil when no well pulls or cancels anything.
public func gravityField(_ wells: [WetGravityPull], _ tilt: (Double, Double)) -> WetFlowField? {
    let list = wells.filter { !$0.points.isEmpty && $0.reach > 0 && ($0.mass != 0 || $0.override > 0) }.map { w in
        var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
        for p in w.points {
            x0 = Swift.min(x0, p.x); y0 = Swift.min(y0, p.y)
            x1 = Swift.max(x1, p.x); y1 = Swift.max(y1, p.y)
        }
        return (points: w.points, k: 2 * FLOW_ACCEL * w.mass, reach: w.reach, override: w.override, x0: x0 - w.reach, y0: y0 - w.reach, x1: x1 + w.reach, y1: y1 + w.reach)
    }
    if list.isEmpty { return nil }
    return { x, y in
        var vx = 0.0
        var vy = 0.0
        var cancel = 0.0
        for w in list {
            if x < w.x0 || x > w.x1 || y < w.y0 || y > w.y1 { continue }
            // The nearest point of the path.
            let pts = w.points
            var best = Double.infinity
            var qx = pts[0].x
            var qy = pts[0].y
            for i in 0..<pts.count {
                let a = pts[i]
                let b = pts[i + 1 < pts.count ? i + 1 : i]
                let ex = b.x - a.x
                let ey = b.y - a.y
                let len2 = ex * ex + ey * ey
                var t = len2 > 0 ? ((x - a.x) * ex + (y - a.y) * ey) / len2 : 0
                t = t < 0 ? 0 : t > 1 ? 1 : t
                let px = a.x + t * ex
                let py = a.y + t * ey
                let d2 = (px - x) * (px - x) + (py - y) * (py - y)
                if d2 < best {
                    best = d2
                    qx = px
                    qy = py
                }
            }
            let d = best.squareRoot()
            if d >= w.reach { continue }
            let u = 1 - d / w.reach
            if w.override * u > cancel { cancel = w.override * u }
            if d < 0.5 || w.k == 0 { continue }
            let f = (w.k * u * u) / d
            vx += (qx - x) * f
            vy += (qy - y) * f
        }
        return (vx - tilt.0 * cancel, vy - tilt.1 * cancel)
    }
}

/// A flow field times `strength` with a terrain's push added (one field the world runs at strength 1).
public func withTerrain(_ flow: WetFlowField?, _ strength: Double, _ terrain: @escaping WetFlowField) -> WetFlowField {
    guard let flow else { return terrain }
    return { x, y in
        let a = flow(x, y)
        let b = terrain(x, y)
        return (a.0 * strength + b.0, a.1 * strength + b.1)
    }
}
