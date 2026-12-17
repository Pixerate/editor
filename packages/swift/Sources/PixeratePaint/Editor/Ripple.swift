import Foundation
import PixerateCore
import PixerateRaster

/**
 * Water-ripple distortion paint (`marks.kind: "ripple"`, `engine: "ripple"`, `paint-editor/ripple.ts`).
 */

public struct RippleStrokeSummary: Equatable, Sendable {
    public var shape: String
    public var maxDisplacement: Double
    public var layers: [String]
    public var skippedLayers: [String]

    public init(shape: String, maxDisplacement: Double, layers: [String], skippedLayers: [String]) {
        self.shape = shape
        self.maxDisplacement = maxDisplacement
        self.layers = layers
        self.skippedLayers = skippedLayers
    }

    public var json: JSONValue {
        [
            "shape": .string(shape),
            "maxDisplacement": .number(maxDisplacement),
            "layers": .array(layers.map { .string($0) }),
            "skippedLayers": .array(skippedLayers.map { .string($0) }),
        ]
    }
}

/// The ink channels a ripple moves with a layer's paint.
public typealias RippleInks = LayerInks

public struct RippleTarget {
    public var id: String
    public var editable: Bool
    public var lockTransparency: Bool
    public var offset: LayerOffset
    public var base: TiledSurface
    public var baseLight: TiledSurface?
    public var baseThick: ThickChannels?
    public var baseInks: RippleInks? = nil
}

public struct RippleLayerOutput {
    public var id: String
    public var surface: TiledSurface
    public var light: TiledSurface?
    public var thick: ThickChannels?
    /// The ink channels the ripple moved (only those it changed), or nil.
    public var inks: RippleInks? = nil
    public var changed: Bool
}

public struct RippleDistanceGrid: Sendable {
    public var rect: RasterRect
    public var step: Int
    public var cols: Int
    public var rows: Int
    public var absD: [Float]
    public var limit: [Float]
    public var nx: [Float]
    public var ny: [Float]
    public var weight: [Float]
    public var shape: String
}

/**
 * Warps a layer's ink channels with its paint. Fluorescence and phosphor are painted colour, so they
 * resample like it; thermochromic and chroma bytes are codes (a threshold, an ink kind) that must not
 * mix, so they take the nearest pixel; ferrofluid is one amount per pixel, like light.
 */
private func warpRippleInks(_ inks: RippleInks?, _ field: DisplacementField, _ options: WarpSurfaceOptions) -> (inks: RippleInks, bounds: RasterRect?)? {
    guard let inks else { return nil }
    var out = RippleInks()
    var bounds: RasterRect?
    var changed = false
    func move(_ key: WritableKeyPath<RippleInks, TiledSurface?>, _ warp: (TiledSurface) -> (surface: TiledSurface, bounds: RasterRect?)) {
        guard let base = inks[keyPath: key], base.tileCount > 0 else { return }
        let warped = warp(base)
        guard surfaceDiffers(warped.surface, base) else { return }
        out[keyPath: key] = warped.surface
        bounds = unionRectOpt(bounds, warped.bounds)
        changed = true
    }
    move(\.fluor) { let r = warpTiledSurfaceRgba($0, field, options); return (r.surface, r.bounds) }
    move(\.thermo) { let r = warpTiledSurfaceNearest($0, field, options); return (r.surface, r.bounds) }
    move(\.chroma) { let r = warpTiledSurfaceNearest($0, field, options); return (r.surface, r.bounds) }
    move(\.phosphor) { let r = warpTiledSurfaceRgba($0, field, options); return (r.surface, r.bounds) }
    move(\.ferro) { let r = warpTiledSurfaceChannel($0, field, options); return (r.surface, r.bounds) }
    return changed ? (out, bounds) : nil
}

struct RippleStrokeDriverInit {
    var brush: PaintBrush
    var targets: [RippleTarget]
    var selection: PaintSelection?
    var copies: [StrokeCopy]
}

@inline(__always)
private func rippleSmoothstep(_ edge0: Double, _ edge1: Double, _ x: Double) -> Double {
    let t = Swift.max(0.0, Swift.min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)
}

/// Computes the local ripple reach in pixels at a sample point `p` for `brush`.
public func localRippleReachPx(_ brush: PaintBrush, _ p: PenPoint) -> Double {
    let ripple = brushRipple(brush)
    let tipRadius = Swift.max(1.0, brush.tip.size * 0.5)
    let minS = Swift.max(0.15, brush.dynamics.minSize)
    let pScale = brush.tip.pressureSize
        ? minS + (1.0 - minS) * Swift.max(0.0, Swift.min(1.0, p.pressure ?? 1.0))
        : 1.0
    return Swift.max(2.0, ripple.reach * tipRadius * pScale)
}

/// Builds the coarse-grid Euclidean distance and outward normal field for one ripple stroke copy.
public func buildRippleDistanceGrid(
    _ rawPoints: [PenPoint],
    _ brush: PaintBrush
) -> RippleDistanceGrid {
    let tipRadius = Swift.max(1.0, brush.tip.size * 0.5)
    let classification = classifyVortexShape(
        rawPoints,
        brush.tip.size,
        brush.tip.smoothing,
        brush.pressureSmoothing
    )
    let shape = classification.shape
    let vertices = classification.vertices
    let step = Swift.max(1, Swift.min(4, Int(JS.round(tipRadius / 6.0))))

    if vertices.isEmpty {
        return RippleDistanceGrid(
            rect: RasterRect(x: 0, y: 0, width: step, height: step),
            step: step,
            cols: 2,
            rows: 2,
            absD: [Float](repeating: 0, count: 4),
            limit: [Float](repeating: 0, count: 4),
            nx: [Float](repeating: 0, count: 4),
            ny: [Float](repeating: 0, count: 4),
            weight: [Float](repeating: 0, count: 4),
            shape: shape
        )
    }

    let reaches = vertices.map { localRippleReachPx(brush, $0) }
    var minX = Double.infinity, minY = Double.infinity
    var maxX = -Double.infinity, maxY = -Double.infinity
    var maxReach = 0.0
    for i in 0..<vertices.count {
        let p = vertices[i]
        let r = reaches[i]
        if p.x < minX { minX = p.x }
        if p.y < minY { minY = p.y }
        if p.x > maxX { maxX = p.x }
        if p.y > maxY { maxY = p.y }
        if r > maxReach { maxReach = r }
    }

    let margin = Int(ceil(maxReach + Double(step) * 3.0))
    let rx0 = Int(floor(minX - Double(margin)))
    let ry0 = Int(floor(minY - Double(margin)))
    let rx1 = Int(ceil(maxX + Double(margin)))
    let ry1 = Int(ceil(maxY + Double(margin)))
    let cols = Swift.max(3, Int(ceil(Double(rx1 - rx0) / Double(step))) + 1)
    let rows = Swift.max(3, Int(ceil(Double(ry1 - ry0) / Double(step))) + 1)
    let rect = RasterRect(x: rx0, y: ry0, width: (cols - 1) * step, height: (rows - 1) * step)
    let count = cols * rows
    var absD = [Float](repeating: 0, count: count)
    var limit = [Float](repeating: 0, count: count)
    var nx = [Float](repeating: 0, count: count)
    var ny = [Float](repeating: 0, count: count)
    var weight = [Float](repeating: 0, count: count)

    if shape == "point" {
        var cx = 0.0, cy = 0.0, R = 0.0
        for i in 0..<vertices.count {
            cx += vertices[i].x
            cy += vertices[i].y
            R += reaches[i]
        }
        cx /= Double(vertices.count)
        cy /= Double(vertices.count)
        R /= Double(vertices.count)
        let rc = Swift.max(1.5, Swift.min(tipRadius * 0.45, R * 0.35))

        for r in 0..<rows {
            let y = Double(rect.y + r * step)
            for c in 0..<cols {
                let x = Double(rect.x + c * step)
                let idx = r * cols + c
                let dx = x - cx
                let dy = y - cy
                let d = hypot(dx, dy)
                if d >= R || d <= 1e-5 { continue }
                absD[idx] = Float(d)
                limit[idx] = Float(R)
                nx[idx] = Float(dx / d)
                ny[idx] = Float(dy / d)
                weight[idx] = Float(d / hypot(d, rc * 0.4))
            }
        }
        return RippleDistanceGrid(rect: rect, step: step, cols: cols, rows: rows, absD: absD, limit: limit, nx: nx, ny: ny, weight: weight, shape: shape)
    }

    var rawD = [Float](repeating: 0, count: count)
    var reachGrid = [Float](repeating: 0, count: count)
    let segCount = shape == "closed" ? vertices.count : vertices.count - 1
    let loopInteriorReach = shape == "closed" ? Swift.max(maxReach, hypot(maxX - minX, maxY - minY) * 0.6) : maxReach

    for r in 0..<rows {
        let y = Double(rect.y + r * step)
        for c in 0..<cols {
            let x = Double(rect.x + c * step)
            let idx = r * cols + c
            var bestD2 = Double.infinity
            var bestReach = maxReach
            for i in 0..<segCount {
                let j = (i + 1) % vertices.count
                let ax = vertices[i].x, ay = vertices[i].y
                let bx = vertices[j].x, by = vertices[j].y
                let abx = bx - ax, aby = by - ay
                let len2 = abx * abx + aby * aby
                let t = len2 > 1e-8 ? Swift.max(0.0, Swift.min(1.0, ((x - ax) * abx + (y - ay) * aby) / len2)) : 0.0
                let px = ax + t * abx, py = ay + t * aby
                let d2 = (x - px) * (x - px) + (y - py) * (y - py)
                if d2 < bestD2 {
                    bestD2 = d2
                    bestReach = reaches[i] + t * (reaches[j] - reaches[i])
                }
            }
            let dist = sqrt(bestD2)
            let inside = shape == "closed" && pointInPolygon(x, y, vertices)
            rawD[idx] = Float(inside ? -dist : dist)
            reachGrid[idx] = Float(bestReach)
        }
    }

    let smoothD = smoothGrid3x3(rawD, cols, rows, 2)
    let rc = Swift.max(1.5, tipRadius * (shape == "closed" ? 0.55 : 0.4))

    for r in 0..<rows {
        let rPrev = r > 0 ? r - 1 : 0
        let rNext = r < rows - 1 ? r + 1 : rows - 1
        let dySpan = Double((rNext - rPrev) * step)
        for c in 0..<cols {
            let idx = r * cols + c
            let dExact = Double(rawD[idx])
            let R = Double(reachGrid[idx])
            let lim = dExact < 0 ? loopInteriorReach : R
            let ad = abs(dExact)
            if ad >= lim { continue }

            let cPrev = c > 0 ? c - 1 : 0
            let cNext = c < cols - 1 ? c + 1 : cols - 1
            let dxSpan = Double((cNext - cPrev) * step)
            let gx = (Double(smoothD[r * cols + cNext]) - Double(smoothD[r * cols + cPrev])) / dxSpan
            let gy = (Double(smoothD[rNext * cols + c]) - Double(smoothD[rPrev * cols + c])) / dySpan
            let gradMag = hypot(gx, gy)
            if gradMag <= 1e-5 { continue }

            nx[idx] = Float(gx / gradMag)
            ny[idx] = Float(gy / gradMag)
            let axisWeight = rippleSmoothstep(0.08, 0.55, gradMag)
            let core = shape == "closed" ? 1.0 : ad / hypot(ad, rc * 0.4)
            absD[idx] = Float(ad)
            limit[idx] = Float(lim)
            weight[idx] = Float(core * axisWeight)
        }
    }

    return RippleDistanceGrid(rect: rect, step: step, cols: cols, rows: rows, absD: absD, limit: limit, nx: nx, ny: ny, weight: weight, shape: shape)
}

private func sampleScalarGrid(_ values: [Float], _ field: DisplacementField, _ x: Double, _ y: Double) -> Double {
    let gx = (x - Double(field.rect.x)) / Double(field.step)
    let gy = (y - Double(field.rect.y)) / Double(field.step)
    let maxCol = field.cols - 1
    let maxRow = field.rows - 1
    if gx <= 0 || gy <= 0 || gx >= Double(maxCol) || gy >= Double(maxRow) { return 0 }
    let c0 = Int(floor(gx))
    let r0 = Int(floor(gy))
    let c1 = Swift.min(maxCol, c0 + 1)
    let r1 = Swift.min(maxRow, r0 + 1)
    let tx = gx - Double(c0)
    let ty = gy - Double(r0)
    let omtX = 1.0 - tx
    let omtY = 1.0 - ty
    let i00 = r0 * field.cols + c0
    let i10 = r0 * field.cols + c1
    let i01 = r1 * field.cols + c0
    let i11 = r1 * field.cols + c1
    return (
        Double(values[i00]) * omtX * omtY +
        Double(values[i10]) * tx * omtY +
        Double(values[i01]) * omtX * ty +
        Double(values[i11]) * tx * ty
    )
}

/// Evaluates damped concentric refraction displacement and wave-crest lighting at `progress` (`0..1`).
public func evaluateRippleField(
    _ grids: [RippleDistanceGrid],
    _ brush: PaintBrush,
    _ progress: Double
) -> (field: DisplacementField, crest: [Float])? {
    let travelCycles = 2.0
    let p = Swift.max(0.0, Swift.min(1.0, progress))
    let ripple = brushRipple(brush)
    if p <= 1e-5 || grids.isEmpty || ripple.amplitude <= 1e-5 { return nil }

    let tipRadius = Swift.max(1.0, brush.tip.size * 0.5)
    let lambdaPx = Swift.max(4.0, ripple.wavelength * tipRadius)
    let phaseShift = p >= 1.0 ? 0.0 : 2.0 * Double.pi * travelCycles * (1.0 - p)
    let front = p >= 1.0 ? 2.0 : p * 1.25

    var evaluated: [(field: DisplacementField, crest: [Float])] = []
    for grid in grids {
        let count = grid.cols * grid.rows
        var dx = [Float](repeating: 0, count: count)
        var dy = [Float](repeating: 0, count: count)
        var crest = [Float](repeating: 0, count: count)
        var maxDisplacement = 0.0

        for i in 0..<count {
            let w = Double(grid.weight[i])
            let lim = Double(grid.limit[i])
            let d = Double(grid.absD[i])
            if w <= 0 || lim <= 0 || d >= lim { continue }

            let s = d / lim
            if p < 1.0 && s >= front { continue }

            let lead = p >= 1.0 ? 1.0 : rippleSmoothstep(0.0, 0.25, front - s)
            let win = (1.0 - s * s) * (1.0 - s * s)
            let damp = exp(-ripple.damping * 3.0 * s)
            let env = win * damp * lead * w
            let phi = (2.0 * Double.pi * d) / lambdaPx + phaseShift
            let ampPx = ripple.amplitude * Swift.min(lim * 0.28, lambdaPx * 0.42)
            let mag = -ampPx * sin(phi) * env
            let gx = Double(grid.nx[i])
            let gy = Double(grid.ny[i])
            let ux = gx * mag
            let uy = gy * mag
            dx[i] = Float(ux)
            dy[i] = Float(uy)
            let disp = hypot(ux, uy)
            if disp > maxDisplacement { maxDisplacement = disp }

            let slope = cos(phi) * env
            crest[i] = Float(slope * (gx * -0.6 + gy * -0.8))
        }

        if maxDisplacement > 1e-4 {
            evaluated.append((
                field: DisplacementField(rect: grid.rect, step: grid.step, cols: grid.cols, rows: grid.rows, dx: dx, dy: dy, maxDisplacement: maxDisplacement),
                crest: crest
            ))
        }
    }

    guard !evaluated.isEmpty else { return nil }
    if evaluated.count == 1 { return evaluated[0] }

    var combinedField = evaluated[0].field
    for i in 1..<evaluated.count {
        combinedField = composeDisplacementFields(combinedField, evaluated[i].field)
    }
    var combinedCrest = [Float](repeating: 0, count: combinedField.cols * combinedField.rows)
    for r in 0..<combinedField.rows {
        let y = Double(combinedField.rect.y + r * combinedField.step)
        for c in 0..<combinedField.cols {
            let x = Double(combinedField.rect.x + c * combinedField.step)
            var sum = 0.0
            for entry in evaluated {
                sum += sampleScalarGrid(entry.crest, entry.field, x, y)
            }
            combinedCrest[r * combinedField.cols + c] = Float(Swift.max(-1.0, Swift.min(1.0, sum)))
        }
    }
    return (combinedField, combinedCrest)
}

/// Adds specular liquid highlights on sunlit wave crests and subtle shading in troughs.
public func applyRippleSheen(
    _ surface: TiledSurface,
    _ field: DisplacementField,
    _ crest: [Float],
    _ sheen: Double,
    offset: LayerOffset = LayerOffset(x: 0, y: 0),
    selection: PaintSelection? = nil
) -> TiledSurface {
    if sheen <= 1e-4 || surface.channels != 4 || surface.tileCount == 0 || field.maxDisplacement <= 1e-4 {
        return surface
    }
    let dstX0 = field.rect.x
    let dstY0 = field.rect.y
    let dstX1 = field.rect.x + field.rect.width
    let dstY1 = field.rect.y + field.rect.height
    if dstX1 <= dstX0 || dstY1 <= dstY0 { return surface }

    let localRect = RasterRect(x: dstX0 - offset.x, y: dstY0 - offset.y, width: dstX1 - dstX0, height: dstY1 - dstY0)
    var buf = readRegion(surface, localRect)

    var anyOpaque = false
    var ai = 3
    while ai < buf.count {
        if buf[ai] > 0 { anyOpaque = true; break }
        ai += 4
    }
    if !anyOpaque { return surface }

    var changedPixels = 0
    for row in 0..<localRect.height {
        let y = dstY0 + row
        let rowOff = row * localRect.width
        for col in 0..<localRect.width {
            let idx = (rowOff + col) * 4
            if buf[idx + 3] == 0 { continue }

            let x = dstX0 + col
            let lit = sampleScalarGrid(crest, field, Double(x), Double(y))
            if abs(lit) < 1e-4 { continue }

            var selW = 1.0
            if let selection {
                if x < 0 || y < 0 || x >= selection.width || y >= selection.height { continue }
                selW = Double(selection.data[y * selection.width + x]) / 255.0
                if selW <= 0 { continue }
            }

            let w = sheen * selW
            let r0 = Int(buf[idx]), g0 = Int(buf[idx + 1]), b0 = Int(buf[idx + 2])
            var r1 = r0, g1 = g0, b1 = b0

            if lit > 0 {
                let spec = Swift.min(0.85, (lit * 0.35 + lit * lit * 0.55) * w)
                r1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(r0) + Double(255 - r0) * spec))))
                g1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(g0) + Double(255 - g0) * spec))))
                b1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(b0) + Double(255 - b0) * spec))))
            } else {
                let shade = Swift.max(0.55, 1.0 + lit * 0.28 * w)
                r1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(r0) * shade))))
                g1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(g0) * shade))))
                b1 = Swift.max(0, Swift.min(255, Int(JS.round(Double(b0) * shade))))
            }

            if r1 != r0 || g1 != g0 || b1 != b0 {
                buf[idx] = UInt8(r1)
                buf[idx + 1] = UInt8(g1)
                buf[idx + 2] = UInt8(b1)
                changedPixels += 1
            }
        }
    }

    return changedPixels == 0 ? surface : writeRegion(surface, localRect, buf)
}

/// Builds the live guide segments shown while drawing a ripple stroke (`"ripple"` and `"ripple-reach"`).
func rippleGuideSegments(
    _ rawPoints: [PenPoint],
    _ brush: PaintBrush,
    _ copies: [StrokeCopy]
) -> [(from: Point2, to: Point2, kind: String)] {
    if rawPoints.isEmpty { return [] }
    var out: [(from: Point2, to: Point2, kind: String)] = []
    let tipRadius = Swift.max(1.0, brush.tip.size * 0.5)
    let smoothed = smoothVortexPoints(rawPoints, brush.tip.smoothing, brush.pressureSmoothing)
    let classification = classifyVortexShape(
        rawPoints,
        brush.tip.size,
        brush.tip.smoothing,
        brush.pressureSmoothing
    )
    let reaches = smoothed.map { localRippleReachPx(brush, $0) }
    let activeCopies = copies.isEmpty ? [IDENTITY_COPY] : copies

    for copy in activeCopies {
        let pts = smoothed.map { copy.map($0) }
        if pts.count == 1 || classification.shape == "point" {
            let c = pts[0]
            let R = reaches.first ?? localRippleReachPx(brush, PenPoint(x: c.x, y: c.y, pressure: 1))
            let rCore = Swift.max(2.0, Swift.min(tipRadius, R * 0.25))
            let steps = 16
            for i in 0..<steps {
                let a0 = (Double(i) / Double(steps)) * Double.pi * 2.0
                let a1 = (Double(i + 1) / Double(steps)) * Double.pi * 2.0
                out.append((
                    from: Point2(x: c.x + cos(a0) * rCore, y: c.y + sin(a0) * rCore),
                    to: Point2(x: c.x + cos(a1) * rCore, y: c.y + sin(a1) * rCore),
                    kind: "ripple"
                ))
                out.append((
                    from: Point2(x: c.x + cos(a0) * R, y: c.y + sin(a0) * R),
                    to: Point2(x: c.x + cos(a1) * R, y: c.y + sin(a1) * R),
                    kind: "ripple-reach"
                ))
            }
            continue
        }

        for i in 0..<(pts.count - 1) {
            out.append((
                from: Point2(x: pts[i].x, y: pts[i].y),
                to: Point2(x: pts[i + 1].x, y: pts[i + 1].y),
                kind: "ripple"
            ))
        }
        if classification.shape == "closed" {
            out.append((
                from: Point2(x: pts[pts.count - 1].x, y: pts[pts.count - 1].y),
                to: Point2(x: pts[0].x, y: pts[0].y),
                kind: "ripple"
            ))
        }

        var left: [Point2] = []
        var right: [Point2] = []
        for i in 0..<pts.count {
            let prev = i > 0 ? pts[i - 1] : (classification.shape == "closed" ? pts[pts.count - 1] : pts[0])
            let next = (i + 1 < pts.count) ? pts[i + 1] : (classification.shape == "closed" ? pts[0] : pts[pts.count - 1])
            let dx = next.x - prev.x
            let dy = next.y - prev.y
            let len = hypot(dx, dy)
            let invLen = len > 0 ? 1.0 / len : 1.0
            let nx = -dy * invLen
            let ny = dx * invLen
            let r = reaches[i]
            left.append(Point2(x: pts[i].x + nx * r, y: pts[i].y + ny * r))
            right.append(Point2(x: pts[i].x - nx * r, y: pts[i].y - ny * r))
        }
        if left.count >= 2 {
            for i in 0..<(left.count - 1) {
                out.append((from: left[i], to: left[i + 1], kind: "ripple-reach"))
                out.append((from: right[i], to: right[i + 1], kind: "ripple-reach"))
            }
            if classification.shape == "closed" {
                out.append((from: left[left.count - 1], to: left[0], kind: "ripple-reach"))
                out.append((from: right[right.count - 1], to: right[0], kind: "ripple-reach"))
            } else {
                out.append((from: left[0], to: right[0], kind: "ripple-reach"))
                out.append((from: left[left.count - 1], to: right[right.count - 1], kind: "ripple-reach"))
            }
        }
    }
    return out
}

final class RippleStrokeDriver {
    let initValues: RippleStrokeDriverInit
    private var rawPoints: [PenPoint] = []
    private var grids: [RippleDistanceGrid] = []
    private var displacementField: DisplacementField? = nil
    private var outputs: [RippleLayerOutput] = []
    private var changedBounds: RasterRect? = nil
    private var summary = RippleStrokeSummary(shape: "point", maxDisplacement: 0, layers: [], skippedLayers: [])
    var dabCount = 0

    init(_ initValues: RippleStrokeDriverInit) {
        self.initValues = initValues
    }

    func push(_ points: [PenPoint]) -> [RasterRect] {
        rawPoints.append(contentsOf: points)
        return []
    }

    func finish() -> (outputs: [RippleLayerOutput], bounds: RasterRect?, summary: RippleStrokeSummary) {
        let i = initValues
        let brush = i.brush
        let ripple = brushRipple(brush)
        let skippedLayers = i.targets.filter { !$0.editable }.map(\.id)

        if rawPoints.isEmpty {
            summary = RippleStrokeSummary(shape: "point", maxDisplacement: 0, layers: [], skippedLayers: skippedLayers)
            return ([], nil, summary)
        }

        let activeCopies = i.copies.isEmpty ? [IDENTITY_COPY] : i.copies
        let primaryClass = classifyVortexShape(
            rawPoints,
            brush.tip.size,
            brush.tip.smoothing,
            brush.pressureSmoothing
        )
        grids = activeCopies.map { copy in
            buildRippleDistanceGrid(rawPoints.map { copy.map($0) }, brush)
        }

        guard let evaluated = evaluateRippleField(grids, brush, 1.0) else {
            outputs = i.targets.map {
                RippleLayerOutput(id: $0.id, surface: $0.base, light: $0.baseLight, thick: $0.baseThick, changed: false)
            }
            summary = RippleStrokeSummary(shape: primaryClass.shape, maxDisplacement: 0, layers: [], skippedLayers: skippedLayers)
            return (outputs, nil, summary)
        }

        let field = evaluated.field
        let crest = evaluated.crest
        displacementField = field

        var nextOutputs: [RippleLayerOutput] = []
        var changedLayers: [String] = []
        var bounds: RasterRect? = nil

        for tgt in i.targets {
            if !tgt.editable {
                nextOutputs.append(RippleLayerOutput(id: tgt.id, surface: tgt.base, light: tgt.baseLight, thick: tgt.baseThick, changed: false))
                continue
            }

            let warpOpts = WarpSurfaceOptions(scale: 1.0, offset: tgt.offset, selection: i.selection, lockTransparency: tgt.lockTransparency)
            let channelOpts = WarpSurfaceOptions(scale: 1.0, offset: tgt.offset, selection: i.selection, lockTransparency: false)
            var layerBounds: RasterRect? = nil

            let rgbaRes = warpTiledSurfaceRgba(tgt.base, field, warpOpts)
            var nextSurface = applyRippleSheen(rgbaRes.surface, field, crest, ripple.sheen, offset: tgt.offset, selection: i.selection)
            layerBounds = unionRectOpt(layerBounds, rgbaRes.bounds)

            var nextLight = tgt.baseLight
            var lightChanged = false
            if let baseLight = tgt.baseLight, baseLight.tileCount > 0 {
                let lightRes = warpTiledSurfaceChannel(baseLight, field, channelOpts)
                lightChanged = surfaceDiffers(lightRes.surface, baseLight)
                if lightChanged {
                    nextLight = lightRes.surface
                    layerBounds = unionRectOpt(layerBounds, lightRes.bounds)
                }
            }

            var nextThick = tgt.baseThick
            var reliefChanged = false
            if let baseThick = tgt.baseThick {
                let wHeight = warpTiledSurfaceChannel(baseThick.height, field, channelOpts)
                let wMat = warpTiledSurfaceNearest(baseThick.material, field, channelOpts)
                let wFilm = warpTiledSurfaceNearest(baseThick.film, field, channelOpts)
                let height = wHeight.surface
                let material = wMat.surface
                let film = wFilm.surface
                var puff = baseThick.puff
                var puffStyle = baseThick.puffStyle
                var wax = baseThick.wax
                var flock = baseThick.flock
                var reflection = baseThick.reflection
                var sculpt = baseThick.sculpt
                var refraction = baseThick.refraction
                if let p = puff {
                    let wPuff = warpTiledSurfaceNearest(p, field, channelOpts)
                    puff = wPuff.surface
                    layerBounds = unionRectOpt(layerBounds, wPuff.bounds)
                }
                if let ps = puffStyle {
                    let wPuffStyle = warpTiledSurfaceNearest(ps, field, channelOpts)
                    puffStyle = wPuffStyle.surface
                    layerBounds = unionRectOpt(layerBounds, wPuffStyle.bounds)
                }
                if let w = wax {
                    let wWax = warpTiledSurfaceNearest(w, field, channelOpts)
                    wax = wWax.surface
                    layerBounds = unionRectOpt(layerBounds, wWax.bounds)
                }
                if let f = flock {
                    let wFlock = warpTiledSurfaceNearest(f, field, channelOpts)
                    flock = wFlock.surface
                    layerBounds = unionRectOpt(layerBounds, wFlock.bounds)
                }
                if let r = reflection {
                    let wReflection = warpTiledSurfaceChannel(r, field, channelOpts)
                    reflection = wReflection.surface
                    layerBounds = unionRectOpt(layerBounds, wReflection.bounds)
                }
                if let s = sculpt {
                    let wSculpt = warpTiledSurfaceChannel(s, field, channelOpts)
                    sculpt = wSculpt.surface
                    layerBounds = unionRectOpt(layerBounds, wSculpt.bounds)
                }
                if let rf = refraction {
                    let wRefraction = warpTiledSurfaceChannel(rf, field, channelOpts)
                    refraction = wRefraction.surface
                    layerBounds = unionRectOpt(layerBounds, wRefraction.bounds)
                }
                reliefChanged =
                    surfaceDiffers(height, baseThick.height) ||
                    surfaceDiffers(material, baseThick.material) ||
                    surfaceDiffers(film, baseThick.film) ||
                    (puff != nil && surfaceDiffers(puff!, baseThick.puff!)) ||
                    (puffStyle != nil && surfaceDiffers(puffStyle!, baseThick.puffStyle!)) ||
                    (wax != nil && surfaceDiffers(wax!, baseThick.wax!)) ||
                    (flock != nil && surfaceDiffers(flock!, baseThick.flock!)) ||
                    (reflection != nil && surfaceDiffers(reflection!, baseThick.reflection!)) ||
                    (sculpt != nil && surfaceDiffers(sculpt!, baseThick.sculpt!)) ||
                    (refraction != nil && surfaceDiffers(refraction!, baseThick.refraction!))
                if reliefChanged {
                    nextThick = ThickChannels(height: height, material: material, film: film, puff: puff, puffStyle: puffStyle, wax: wax, flock: flock, reflection: reflection, sculpt: sculpt, refraction: refraction)
                    layerBounds = unionRectOpt(layerBounds, unionRectOpt(wHeight.bounds, unionRectOpt(wMat.bounds, wFilm.bounds)))
                }
            }

            let surfaceChanged = surfaceDiffers(nextSurface, tgt.base)
            let inkRes = warpRippleInks(tgt.baseInks, field, channelOpts)
            if let inkRes { layerBounds = unionRectOpt(layerBounds, inkRes.bounds) }
            let changed = surfaceChanged || lightChanged || reliefChanged || inkRes != nil
            if changed {
                changedLayers.append(tgt.id)
                bounds = unionRectOpt(bounds, layerBounds ?? field.rect)
            } else {
                nextSurface = tgt.base
            }

            nextOutputs.append(RippleLayerOutput(id: tgt.id, surface: nextSurface, light: nextLight, thick: nextThick, inks: inkRes?.inks, changed: changed))
        }

        let anyChanged = !changedLayers.isEmpty
        outputs = nextOutputs
        changedBounds = anyChanged ? (bounds ?? field.rect) : nil
        dabCount = anyChanged ? Swift.max(1, rawPoints.count) : 0
        summary = RippleStrokeSummary(
            shape: primaryClass.shape,
            maxDisplacement: anyChanged ? JS.round(field.maxDisplacement * 100.0) / 100.0 : 0,
            layers: changedLayers,
            skippedLayers: skippedLayers
        )
        return (outputs, changedBounds, summary)
    }

    func renderAtProgress(_ progress: Double) -> [(id: String, surface: TiledSurface)] {
        let brush = initValues.brush
        let ripple = brushRipple(brush)
        let evaluated = evaluateRippleField(grids, brush, progress)
        let changedSet = Set(summary.layers)
        var out: [(id: String, surface: TiledSurface)] = []
        for tgt in initValues.targets {
            if !tgt.editable || !changedSet.contains(tgt.id) { continue }
            guard let evaluated else {
                out.append((tgt.id, tgt.base))
                continue
            }
            let warpOpts = WarpSurfaceOptions(scale: 1.0, offset: tgt.offset, selection: initValues.selection, lockTransparency: tgt.lockTransparency)
            let warped = warpTiledSurfaceRgba(tgt.base, evaluated.field, warpOpts)
            let sheened = applyRippleSheen(warped.surface, evaluated.field, evaluated.crest, ripple.sheen, offset: tgt.offset, selection: initValues.selection)
            out.append((tgt.id, sheened))
        }
        return out
    }

    func warpMask(_ mask: TiledSurface, offset: LayerOffset) -> TiledSurface {
        guard let field = displacementField, field.maxDisplacement > 1e-4, mask.channels == 1, mask.tileCount > 0 else { return mask }
        return warpTiledSurfaceChannel(mask, field, WarpSurfaceOptions(scale: 1.0, offset: offset, selection: initValues.selection)).surface
    }

    func layerOutputs() -> [RippleLayerOutput] { outputs }

    func rippleResult() -> RippleStrokeSummary { summary }
}
