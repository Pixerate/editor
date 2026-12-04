import Foundation
import PixerateCore
import PixerateGeometry
import PixerateRaster

// Pattern paints (`vector/pattern.ts`, #568): a fill or stroke that repeats a symbol's art in a
// grid, brick or hex tiling, scaled, rotated and offset, clipped to the shape. The motif is a
// symbol, so editing the symbol updates every pattern that uses it.
//
// A pattern draws as the pattern paint server (`VectorSvgPatternDef`): the motif's art flattened
// to filled outlines (strokes outlined, gradients as their first colour) and repeated over the
// area the shape paints. Patterns carry the symbol's art resolved (`art`, as JSON nodes), like
// instances, so they can draw one node at a time; storage leaves it out.

/// `VECTOR_PATTERN_TILES`.
public let VECTOR_PATTERN_TILES = ["grid", "brick", "hex"]

/// Copies drawn per pattern at most; past it the pattern is cut short (`VECTOR_PATTERN_MAX_CELLS`).
public let VECTOR_PATTERN_MAX_CELLS = 4000

/// A pattern paint (`type: "pattern"`).
public func isVectorPattern(_ paint: JSONValue?) -> Bool {
    paint?.objectValue?["type"] == .string("pattern")
}

/// `num`: a finite number, else `fallback`.
private func patternNum(_ v: JSONValue?, _ fallback: Double) -> Double {
    if let n = v?.numberValue, n.isFinite { return n }
    return fallback
}

/// A pattern paint from untrusted input, or nil (`sanitizeVectorPattern`). Values are clamped to workable ranges.
public func sanitizeVectorPattern(_ input: JSONValue?) -> JSONObject? {
    guard let o = input?.objectValue else { return nil }
    guard o["type"] == .string("pattern"), let symbolId = o["symbolId"]?.stringValue, !symbolId.isEmpty else { return nil }
    var out = JSONObject([("type", "pattern"), ("symbolId", .string(symbolId))])
    if let tile = o["tile"]?.stringValue, tile == "brick" || tile == "hex" { out["tile"] = .string(tile) }
    for key in ["width", "height"] where patternNum(o[key], 0) > 0 { out[key] = .number(JS.min(patternNum(o[key], 0), 1e5)) }
    for key in ["spacingX", "spacingY", "x", "y"] where patternNum(o[key], 0) != 0 { out[key] = .number(JS.max(-1e5, JS.min(1e5, patternNum(o[key], 0)))) }
    if o["offset"] != nil && patternNum(o["offset"], 0.5) != 0.5 { out["offset"] = .number(JS.max(0, JS.min(1, patternNum(o["offset"], 0.5)))) }
    let scale = patternNum(o["scale"], 1)
    if scale > 0 && scale != 1 { out["scale"] = .number(JS.max(0.01, JS.min(100, scale))) }
    let angle = patternNum(o["angle"], 0)
    if angle != 0 { out["angle"] = .number((angle.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)) }
    return out
}

/// The pattern without its resolved art (for storage and comparison; `stripVectorPatternArt`).
public func stripVectorPatternArt(_ p: JSONObject) -> JSONObject {
    if !truthy(p["art"]) { return p }
    var out = p
    out["art"] = Optional<JSONValue>.none
    return out
}

private func patternValue(_ p: JSONObject, _ key: String, _ fallback: Double) -> Double { p[key]?.numberValue ?? fallback }

/// The pattern's placement: symbol space → the shape's own space (`vectorPatternMatrix`).
public func vectorPatternMatrix(_ p: JSONObject) -> VectorMatrix {
    let s = patternValue(p, "scale", 1)
    var m = scaleMatrix(s, s)
    let angle = patternValue(p, "angle", 0)
    if angle != 0 && !angle.isNaN { m = multiplyMatrices(m, rotateMatrix(angle)) }
    return multiplyMatrices(m, VectorMatrix(1, 0, 0, 1, patternValue(p, "x", 0), patternValue(p, "y", 0)))
}

/// The cell step across and down in symbol space, from the art's box (`vectorPatternCell`).
public func vectorPatternCell(_ p: JSONObject, _ artBox: VectorBounds?) -> (width: Double, height: Double) {
    let w = (p["width"]?.numberValue ?? artBox?.width ?? 0) + patternValue(p, "spacingX", 0)
    let h = (p["height"]?.numberValue ?? artBox?.height ?? 0) + patternValue(p, "spacingY", 0)
    return (JS.max(w, 1e-3), JS.max(h, 1e-3))
}

/// Where each copy of the motif goes to cover `area` (the shape's own space): one symbol → shape
/// matrix per cell, row by row (`vectorPatternCells`). `artBox` is the art's box in symbol space;
/// copies whose art cannot reach the area are left out. At most `VECTOR_PATTERN_MAX_CELLS` copies.
public func vectorPatternCells(_ p: JSONObject, _ artBox: VectorBounds?, _ area: VectorBounds) -> [VectorMatrix] {
    guard let artBox else { return [] }
    let placement = vectorPatternMatrix(p)
    let inverse = invertMatrix(placement)
    let corners = [
        Vec2(area.x, area.y), Vec2(area.x + area.width, area.y),
        Vec2(area.x, area.y + area.height), Vec2(area.x + area.width, area.y + area.height),
    ].map { applyMatrix(inverse, $0) }
    let minX = corners.map(\.x).reduce(Double.infinity) { JS.min($0, $1) }
    let maxX = corners.map(\.x).reduce(-Double.infinity) { JS.max($0, $1) }
    let minY = corners.map(\.y).reduce(Double.infinity) { JS.min($0, $1) }
    let maxY = corners.map(\.y).reduce(-Double.infinity) { JS.max($0, $1) }
    let (w, h) = vectorPatternCell(p, artBox)
    let tile = p["tile"]?.stringValue ?? "grid"
    let rowStep = tile == "hex" ? h * 0.75 : h
    let shift = tile == "brick" ? patternValue(p, "offset", 0.5) * w : tile == "hex" ? w / 2 : 0
    // A copy at (cx, cy) covers its art box moved there; keep it if that meets the area.
    let j0 = JS.ceil((minY - (artBox.y + artBox.height)) / rowStep)
    let j1 = JS.floor((maxY - artBox.y) / rowStep)
    var out: [VectorMatrix] = []
    var j = j0
    while j <= j1 {
        let dx = (j.truncatingRemainder(dividingBy: 2) + 2).truncatingRemainder(dividingBy: 2) * shift
        let i0 = JS.ceil((minX - (artBox.x + artBox.width) - dx) / w)
        let i1 = JS.floor((maxX - artBox.x - dx) / w)
        var i = i0
        while i <= i1 {
            if out.count >= VECTOR_PATTERN_MAX_CELLS { return out }
            out.append(multiplyMatrices(VectorMatrix(1, 0, 0, 1, i * w + dx, j * rowStep), placement))
            i += 1
        }
        j += 1
    }
    return out
}

/// One filled outline of the motif, in symbol space (`VectorPatternShape`).
public struct VectorPatternShape: Equatable {
    public var path: BezierPath
    /// CSS colour, with its opacity.
    public var color: String
}

private func hex2(_ v: Int) -> String { (v < 16 ? "0" : "") + String(v, radix: 16) }

/// `toCss`: 0–1 channels as `#rrggbb`, or `rgba(r, g, b, a)` when not opaque.
private func patternCss(_ c: [Double]) -> String {
    let rgb = c.prefix(3).map { Int(JS.round(JS.max(0, JS.min(1, $0)) * 255)) }
    let a = JS.round(JS.max(0, JS.min(1, c[3])) * 1000) / 1000
    if a >= 1 { return "#" + rgb.map(hex2).joined() }
    return "rgba(\(rgb[0]), \(rgb[1]), \(rgb[2]), \(JSONValue.jsNumber(a)))"
}

/// A paint as one colour (`flatColor`): itself, a gradient's first stop, a mesh or freeform's
/// first colour; nil for none and patterns.
private func patternFlatColor(_ paint: JSONValue?, _ opacity: Double) -> String? {
    var color: String?
    var alpha = opacity
    if let s = paint?.stringValue {
        color = s
    } else if isVectorGradient(paint) {
        let stop = paint?["stops"]?.arrayValue?.first
        color = stop?["color"]?.stringValue
        alpha *= stop?["opacity"]?.numberValue ?? 1
    } else if let o = paint?.objectValue {
        if o["type"] == "mesh" {
            color = o["colors"]?.arrayValue?.first?.stringValue
        } else if o["type"] == "freeform" {
            let first = o["points"]?.arrayValue?.first
            color = first?["color"]?.stringValue
            alpha *= first?["opacity"]?.numberValue ?? 1
        }
    }
    guard let color, !color.isEmpty, color != "none", color != "transparent", let rgba = parseVectorColor(color) else { return nil }
    let out = [rgba[0], rgba[1], rgba[2], rgba[3] * alpha]
    return out[3] > 0 ? patternCss(out) : nil
}

/// The motif's art as filled outlines in symbol space, bottom to top (`vectorPatternShapes`): each
/// visible path's fill layers, then its strokes outlined, in flat colour. Groups and nested
/// instances pass their placement and opacity on. Text and nested patterns are left out.
public func vectorPatternShapes(_ art: [VectorNode]) throws -> [VectorPatternShape] {
    var out: [VectorPatternShape] = []
    func addPath(_ node: VectorNode, _ parent: VectorMatrix, _ alpha: Double) throws {
        // The outline as drawn (corners and path effects applied), placed in symbol space.
        let outline = try vectorPathWorldBezier(node, parent)
        for l in vectorPaintLayerNodes(node) {
            if !l.drawn { continue }
            let paint = l.layer["paint"]
            if isVectorPattern(paint) { continue }
            guard let color = patternFlatColor(paint, alpha * (l.layer["opacity"]?.numberValue ?? 1)) else { continue }
            out.append(VectorPatternShape(path: l.kind == "fill" ? outline : try vectorStrokeOutlinePath(outline, l.node), color: color))
        }
    }
    func walk(_ nodes: [VectorNode], _ parent: VectorMatrix, _ opacity: Double, _ depth: Int) throws {
        if depth > 16 { return }
        for node in nodes {
            if !node.isVisible { continue }
            let m = node.transform.map { multiplyMatrices($0, parent) } ?? parent
            let alpha = opacity * (node.opacity ?? 1)
            if alpha <= 0 { continue }
            if node.isGroup { try walk(node.children, m, alpha, depth + 1) }
            else if node.isInstance { try walk(try vectorInstanceArt(node), m, alpha, depth + 1) }
            else if node.isPath { try addPath(node, parent, alpha) }
        }
    }
    try walk(art, IDENTITY_MATRIX, 1, 0)
    return out
}

/// The box of the motif's outlines in symbol space, or nil when it draws nothing (`vectorPatternArtBox`).
public func vectorPatternArtBox(_ shapes: [VectorPatternShape]) -> VectorBounds? {
    var box: VectorBounds?
    for s in shapes {
        guard let b = bezierPathBounds(.commands(s.path)) else { continue }
        let next = VectorBounds(x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY)
        if let cur = box {
            let x = JS.min(cur.x, next.x)
            let y = JS.min(cur.y, next.y)
            box = VectorBounds(x: x, y: y, width: JS.max(cur.x + cur.width, next.x + next.width) - x, height: JS.max(cur.y + cur.height, next.y + next.height) - y)
        } else {
            box = next
        }
    }
    return box
}

/// The motif of an art list (its shapes and box), cached for the last few arts (the TS caches per art array).
private final class PatternMotifCache: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [(art: JSONValue, shapes: [VectorPatternShape], box: VectorBounds?)] = []

    func motif(_ art: JSONValue) throws -> (shapes: [VectorPatternShape], box: VectorBounds?) {
        lock.lock()
        if let hit = entries.first(where: { $0.art == art }) {
            lock.unlock()
            return (hit.shapes, hit.box)
        }
        lock.unlock()
        let nodes = try (art.arrayValue ?? []).map { try VectorNode(json: $0) }
        let shapes = try vectorPatternShapes(nodes)
        let box = vectorPatternArtBox(shapes)
        lock.lock()
        entries.append((art, shapes, box))
        if entries.count > 16 { entries.removeFirst() }
        lock.unlock()
        return (shapes, box)
    }
}

private let motifCache = PatternMotifCache()

private func hasArt(_ p: JSONObject) -> Bool { !(p["art"]?.arrayValue ?? []).isEmpty }

/// The pattern as a paint server over `area` (the shape's own space): the motif's outlines, one
/// tile per outline per copy, all in the painted element's user space (`vectorPatternSvgDef`).
/// A pattern without art (a missing symbol) paints nothing.
public func vectorPatternSvgDef(_ p: JSONObject, _ id: String, _ area: VectorBounds, precision: Int = 3) throws -> VectorSvgPatternDef {
    var tiles: [(d: String, fill: String)] = []
    if hasArt(p), let art = p["art"] {
        let (shapes, box) = try motifCache.motif(art)
        for cell in vectorPatternCells(p, box, area) {
            for s in shapes { tiles.append((bezierPathToSvg(.commands(transformBezierPath(.commands(s.path), cell.tuple)), .init(precision: precision)), s.color)) }
        }
    }
    return VectorSvgPatternDef(id: id, attrs: patternAttrs(area), gradients: [], tiles: tiles)
}

/// The pattern's copies over `area` as symbol → shape matrices, for expanding it into instances (`vectorPatternPlacements`).
public func vectorPatternPlacements(_ p: JSONObject, _ area: VectorBounds) throws -> [VectorMatrix] {
    guard hasArt(p), let art = p["art"] else { return [] }
    return vectorPatternCells(p, try motifCache.motif(art).box, area)
}

/// Maps a pattern's placement through `m` (shape space moved, scaled or rotated; skew is not
/// kept; `transformVectorPattern`).
public func transformVectorPattern(_ p: JSONObject, _ m: VectorMatrix) -> JSONObject {
    let origin = applyMatrix(m, Vec2(patternValue(p, "x", 0), patternValue(p, "y", 0)))
    let k = JS.hypot(m.a, m.b)
    let turn = (JS.atan2(m.b, m.a) * 180) / Double.pi
    var next = p
    next["x"] = .number(origin.x)
    next["y"] = .number(origin.y)
    let scale = patternValue(p, "scale", 1) * k
    if abs(scale - 1) > 1e-9 { next["scale"] = .number(scale) } else { next["scale"] = Optional<JSONValue>.none }
    let angle = ((patternValue(p, "angle", 0) + turn).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
    if angle > 1e-9 && abs(angle - 360) > 1e-9 { next["angle"] = .number(angle) } else { next["angle"] = Optional<JSONValue>.none }
    return next
}

/// Ids of the symbols the patterns in `paints` use (`vectorPatternSymbolIds`).
public func vectorPatternSymbolIds(_ paints: [JSONValue?]) -> Set<String> {
    var out = Set<String>()
    for p in paints where isVectorPattern(p) { if let id = p?["symbolId"]?.stringValue { out.insert(id) } }
    return out
}
