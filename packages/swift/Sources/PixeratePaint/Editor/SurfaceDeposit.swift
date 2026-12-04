import Foundation
import PixerateCore
import PixerateRaster

/**
 * Deposit rules (`paint-editor/surface-deposit.ts`, #964): a surface that takes paint unevenly.
 * What a dry mark stroke changed on each pixel is scaled by a multiplier map (`pattern` noise, bands
 * or rings, from `low` up to full), and with `repel` paint thinner than that beads up into droplets
 * of about `bead` px and lifts between them. Recorded with the stroke and applied when it is
 * committed. Doubles with + − × ÷, `floor` and `dsincos`, then `JS.round`, as the TypeScript does.
 */

public let SURFACE_DEPOSIT_PATTERNS = ["even", "noise", "bands", "rings"]

/// How a surface takes the paint laid on it (`settings.deposit`).
public struct SurfaceDeposit: Equatable, Sendable {
    public var pattern: String
    public var low: Double
    public var scale: Double
    public var angle: Double
    public var repel: Double
    public var bead: Double
    public var seed: Int

    public var json: JSONValue {
        .object([
            "pattern": .string(pattern), "low": .number(low), "scale": .number(scale), "angle": .number(angle),
            "repel": .number(repel), "bead": .number(bead), "seed": .number(Double(seed)),
        ])
    }

    /// Whether the rule changes nothing.
    public var isNeutral: Bool { (pattern == "even" || low == 1) && repel == 0 }
}

public let DEFAULT_SURFACE_DEPOSIT = SurfaceDeposit(pattern: "noise", low: 0.4, scale: 64, angle: 0, repel: 0, bead: 4, seed: 1)

/// Deposit settings with defaults filled in; throws the first problem (`normalizeSurfaceDeposit` in `surface-deposit.ts`).
public func normalizeSurfaceDeposit(_ raw: JSONObject) throws -> SurfaceDeposit {
    func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
    var d = DEFAULT_SURFACE_DEPOSIT
    if let v = raw["pattern"] {
        guard let p = v.stringValue, SURFACE_DEPOSIT_PATTERNS.contains(p) else {
            let text = v.stringValue.map { "\"\($0)\"" } ?? shown(v)
            throw PaintEditorError("deposit: pattern \(text) is not one of \(SURFACE_DEPOSIT_PATTERNS.joined(separator: ", ")).")
        }
        d.pattern = p
    }
    func number(_ key: String, _ lo: Double, _ hi: Double, _ unit: String) throws -> Double? {
        guard let v = raw[key] else { return nil }
        guard let n = v.finite, n >= lo, n <= hi else { throw PaintEditorError("deposit: \(key) \(shown(v)) is out of range; use \(jsText(lo))..\(jsText(hi))\(unit).") }
        return n
    }
    d.low = try number("low", 0, 1, "") ?? d.low
    d.scale = try number("scale", 4, 2048, " px") ?? d.scale
    d.angle = try number("angle", -180, 180, " degrees") ?? d.angle
    d.repel = try number("repel", 0, 1, "") ?? d.repel
    d.bead = try number("bead", 1, 64, " px") ?? d.bead
    if let v = raw["seed"] {
        guard let n = v.finite, n.rounded(.towardZero) == n, abs(n) <= 2_147_483_647 else { throw PaintEditorError("deposit: seed \(shown(v)) must be a whole number.") }
        d.seed = Int(n)
    }
    return d
}

/// Whether a deposit rule acts on strokes of a brush with `engine`: dry mark strokes (dab, mixer, particle and bristle).
func depositTakes(_ engine: String) -> Bool {
    engine == "dab" || engine == "mixer" || engine == "particle" || engine == "bristle"
}

@inline(__always) private func smooth(_ t: Double) -> Double { t * t * (3 - 2 * t) }

/// Value noise in [0, 1) at (x, y) lattice cells.
public func depositNoise(_ x: Double, _ y: Double, _ salt: Int) -> Double {
    let x0 = x.rounded(.down)
    let y0 = y.rounded(.down)
    let tx = smooth(x - x0)
    let ty = smooth(y - y0)
    let ix = Int(x0), iy = Int(y0)
    let a = PixerateRandom.hash2(ix, iy, salt)
    let b = PixerateRandom.hash2(ix + 1, iy, salt)
    let c = PixerateRandom.hash2(ix, iy + 1, salt)
    let e = PixerateRandom.hash2(ix + 1, iy + 1, salt)
    let top = a + (b - a) * tx
    let bottom = c + (e - c) * tx
    return top + (bottom - top) * ty
}

/// The share of a stroke's change the map keeps at document pixel (x, y) on a `width` × `height` canvas.
public func depositMultiplier(_ d: SurfaceDeposit, _ x: Int, _ y: Int, _ width: Int, _ height: Int) -> Double {
    if d.pattern == "even" || d.low == 1 { return 1 }
    let px = Double(x) + 0.5
    let py = Double(y) + 0.5
    let v: Double
    if d.pattern == "noise" {
        v = depositNoise(px / d.scale, py / d.scale, d.seed)
    } else if d.pattern == "bands" {
        let (s, c) = dsincos((d.angle * Double.pi) / 180)
        let (w, _) = dsincos((2 * Double.pi * (px * c + py * s)) / d.scale)
        v = 0.5 + 0.5 * w
    } else {
        let dx = px - Double(width) / 2
        let dy = py - Double(height) / 2
        let (w, _) = dsincos((2 * Double.pi * (dx * dx + dy * dy).squareRoot()) / d.scale)
        v = 0.5 + 0.5 * w
    }
    return d.low + (1 - d.low) * v
}

private let BEAD_SALT = 0x5bd1_e995

/// How much of a change of `load` (0..1) the ground keeps at document pixel (x, y): the map's multiplier, or 0 between beads of thin paint.
public func depositKeep(_ d: SurfaceDeposit, _ x: Int, _ y: Int, _ load: Double, _ width: Int, _ height: Int) -> Double {
    let m = depositMultiplier(d, x, y, width, height)
    if d.repel > 0 {
        let laid = load * m
        if laid < d.repel && depositNoise((Double(x) + 0.5) / d.bead, (Double(y) + 0.5) / d.bead, d.seed ^ BEAD_SALT) <= 1 - laid / d.repel { return 0 }
    }
    return m
}

/**
 * `after` with each pixel's change from `before` scaled by what the ground keeps there
 * (`applySurfaceDeposit` in `surface-deposit.ts`). Straight-alpha RGBA in layer space; `offset`
 * puts them in document space. Tiles with high bit depth samples are left as painted.
 */
public func applySurfaceDeposit(_ d: SurfaceDeposit, _ before: TiledSurface, _ after: TiledSurface, offset: LayerOffset, _ width: Int, _ height: Int) -> TiledSurface {
    if d.isNeutral || before === after { return after }
    return scaleStrokeChange(before, after) { lx, ly, load in depositKeep(d, lx + offset.x, ly + offset.y, load, width, height) }.surface
}

/// The layer-space tiles that differ between two surfaces (`changedTileKeys` in `surface-deposit.ts`).
public func changedTileKeys(_ before: TiledSurface, _ after: TiledSurface) -> [TileKey] {
    var keys: [TileKey] = []
    var seen = Set<TileKey>()
    for (k, t) in after.tiles where before.tiles.get(k) !== t { if seen.insert(k).inserted { keys.append(k) } }
    for k in before.tiles.keys where !after.tiles.has(k) { if seen.insert(k).inserted { keys.append(k) } }
    return keys
}

/**
 * `after` with each pixel's change from `before` scaled by `keepAt(x, y, load)` (layer px; `load`
 * 0..1 is the largest channel change over 255): the result lies `keep` of the way from before to
 * after, in premultiplied colour. Also returns the sums of `load` and of `load × min(1, keep)` over
 * the changed pixels (`scaleStrokeChange` in `surface-deposit.ts`). Tiles with high bit depth
 * samples are left as painted.
 */
public func scaleStrokeChange(_ before: TiledSurface, _ after: TiledSurface, _ keepAt: (Int, Int, Double) -> Double) -> (surface: TiledSurface, load: Double, kept: Double) {
    let keys = changedTileKeys(before, after)
    var load = 0.0
    var kept = 0.0
    if keys.isEmpty { return (after, load, kept) }
    let empty = [UInt8](repeating: 0, count: TILE * TILE * 4)
    var tiles = after.tiles
    var any = false
    for key in keys {
        let bt = before.tiles.get(key)
        let at = after.tiles.get(key)
        if bt?.deep != nil || at?.deep != nil { continue }
        let b = bt?.data ?? empty
        let a = at?.data ?? empty
        let (tx, ty) = tileCoord(key)
        let ox = tx * TILE
        let oy = ty * TILE
        var out = a
        var changed = false
        var i = 0
        while i < out.count {
            defer { i += 4 }
            let br = Double(b[i]), bg = Double(b[i + 1]), bb = Double(b[i + 2]), ba = Double(b[i + 3])
            let ar = Double(a[i]), ag = Double(a[i + 1]), ab = Double(a[i + 2]), aa = Double(a[i + 3])
            let delta = Swift.max(abs(ar - br), abs(ag - bg), abs(ab - bb), abs(aa - ba))
            if delta == 0 { continue }
            let p = i >> 2
            let keep = keepAt(ox + p % TILE, oy + p / TILE, delta / 255)
            load += delta / 255
            kept += (delta / 255) * Swift.min(1, keep)
            if keep >= 1 { continue }
            let af = ba + (aa - ba) * keep
            let alpha = JS.round(af)
            changed = true
            if alpha <= 0 {
                out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0
                continue
            }
            out[i] = UInt8(Swift.min(255, JS.round((br * ba + (ar * aa - br * ba) * keep) / af)))
            out[i + 1] = UInt8(Swift.min(255, JS.round((bg * ba + (ag * aa - bg * ba) * keep) / af)))
            out[i + 2] = UInt8(Swift.min(255, JS.round((bb * ba + (ab * aa - bb * ba) * keep) / af)))
            out[i + 3] = UInt8(alpha)
        }
        if !changed { continue }
        any = true
        if let t = finishTile(out, 4, 0) { tiles.set(key, t) } else { _ = tiles.delete(key) }
    }
    return (any ? TiledSurface(channels: 4, tiles: tiles, defaultValue: 0) : after, load, kept)
}

extension PaintEditorController {
    /// The surface's deposit rule (#964), or nil when it has none that changes anything.
    func surfaceDeposit() -> SurfaceDeposit? {
        guard let raw = doc.surface?.rules["settings"]?.objectValue?["deposit"]?.objectValue, let d = try? normalizeSurfaceDeposit(raw), !d.isNeutral else { return nil }
        return d
    }
}
