import Foundation
import PixerateCore
import PixerateRaster

/**
 * Deposit-time surface rules (`paint-editor/surface-rules.ts`, #964): a `warp` bends every stroke as
 * it is laid, and `mirrors` add copies of every stroke on top of the symmetry guide's. Both shape
 * the stroke's recorded points and copies, so replay does not apply them again.
 */

public let SURFACE_WARP_KINDS = ["twist", "pinch", "bulge", "wave"]

/// The most copies a stroke paints for the guide's symmetry and the surface's mirrors together.
public let MAX_STROKE_COPIES = 63

/// How a surface bends strokes as they are laid.
public struct SurfaceWarp: Equatable, Sendable {
    public var kind: String
    public var strength: Double
    public var radius: Double?
    public var scale: Double

    public var json: JSONValue {
        var o: JSONObject = ["kind": .string(kind), "strength": .number(strength)]
        if let radius { o["radius"] = .number(radius) }
        o["scale"] = .number(scale)
        return .object(o)
    }
}

/// A warp with defaults filled in; throws the first problem (`normalizeSurfaceWarp` in `surface-rules.ts`).
public func normalizeSurfaceWarp(_ raw: JSONObject) throws -> SurfaceWarp {
    func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
    guard let kind = raw["kind"]?.stringValue, SURFACE_WARP_KINDS.contains(kind) else {
        let k = raw["kind"]
        let text = k == nil ? "undefined" : k!.stringValue.map { "\"\($0)\"" } ?? shown(k!)
        throw PaintEditorError("warp: kind \(text) is not one of \(SURFACE_WARP_KINDS.joined(separator: ", ")).")
    }
    var strength = 0.5
    if let v = raw["strength"], v != .null {
        guard let n = v.finite, n >= 0, n <= 1 else { throw PaintEditorError("warp: strength \(shown(v)) is out of range; use 0..1.") }
        strength = n
    }
    var radius: Double?
    if let v = raw["radius"] {
        guard let n = v.finite, n >= 8, n <= 8192 else { throw PaintEditorError("warp: radius \(shown(v)) is out of range; use 8..8192 px.") }
        radius = n
    }
    var scale = 96.0
    if let v = raw["scale"], v != .null {
        guard let n = v.finite, n >= 8, n <= 2048 else { throw PaintEditorError("warp: scale \(shown(v)) is out of range; use 8..2048 px.") }
        scale = n
    }
    return SurfaceWarp(kind: kind, strength: strength, radius: radius, scale: scale)
}

/// Where a warp puts a pen point on a canvas (only `x` and `y` change).
public func warpPoint(_ w: SurfaceWarp, _ width: Int, _ height: Int, _ p: PenPoint) -> PenPoint {
    if w.strength == 0 { return p }
    let cx = Double(width) / 2
    let cy = Double(height) / 2
    var q = p
    if w.kind == "wave" {
        let (s, _) = dsincos((2 * Double.pi * p.x) / w.scale)
        q.y = p.y + w.strength * w.scale * 0.25 * s
        return q
    }
    let r = w.radius ?? Double(Swift.max(width, height)) / 2
    let dx = p.x - cx
    let dy = p.y - cy
    let d = (dx * dx + dy * dy).squareRoot()
    if d >= r { return p }
    let u = 1 - d / r
    let f = u * u
    if w.kind == "twist" {
        let (s, c) = dsincos(w.strength * Double.pi * f)
        q.x = cx + dx * c - dy * s
        q.y = cy + dx * s + dy * c
        return q
    }
    let k = w.kind == "pinch" ? 1 - w.strength * 0.5 * f : 1 + w.strength * 0.5 * f
    q.x = cx + dx * k
    q.y = cy + dy * k
    return q
}

/// The guide's copies and the surface's mirror copies together, without the stroke itself, at most `MAX_STROKE_COPIES`.
public func combineCopies(_ guide: [Affine], _ surface: [Affine]) -> [Affine] {
    if surface.isEmpty { return guide }
    var out = guide
    for s in surface {
        for g in [IDENTITY_AFFINE] + guide {
            if out.count >= MAX_STROKE_COPIES { return out }
            out.append(composeAffine(s, g))
        }
    }
    return out
}

extension PaintEditorController {
    /// Extra copies every new stroke paints: the symmetry guide's, and the surface's mirrors (#964) on top.
    func strokeCopies() -> [Affine] {
        let guide = symmetryCopies(guides.symmetry)
        guard let m = doc.surface?.rules["settings"]?.objectValue?["mirrors"]?.objectValue else { return guide }
        var raw = m
        raw["center"] = pointJSON(Double(doc.canvas.width) / 2, Double(doc.canvas.height) / 2)
        return combineCopies(guide, symmetryCopies(normalizeSymmetry(raw, defaultGuides(doc.canvas).symmetry)))
    }

    /// The surface's warp (#964) as a pen filter, or nil.
    func surfaceWarpFilter() -> ((PenPoint) -> PenPoint)? {
        guard let raw = doc.surface?.rules["settings"]?.objectValue?["warp"]?.objectValue, let w = try? normalizeSurfaceWarp(raw) else { return nil }
        let width = doc.canvas.width, height = doc.canvas.height
        return { p in warpPoint(w, width, height, p) }
    }
}
