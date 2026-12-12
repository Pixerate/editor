import Foundation
import PixerateCore
import PixerateRaster

/**
 * Traces an image (or a masked region of one) into painterly strokes (`trace-strokes.ts`, #1118).
 * The TS core is the specification and the strokes must match it to the last bit, so this is a
 * line-by-line port: keep every sum in the same order, and use `JS` for the elementary functions.
 */

public let TRACE_MODES = ["flow", "fixed-angle", "contours"]
/// The longest side the image is analysed at; larger images are averaged down first.
public let TRACE_WORK_SIDE = 512
/// The most strokes and points one trace returns (what one `paint_strokes` call takes).
public let MAX_TRACE_STROKES = 2000
public let MAX_TRACE_POINTS = 200_000

public struct TracePoint: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
}

/// Where strokes may go. Every part given must hold (polygons and colour and lightness).
public struct TraceMask: Sendable {
    public var polygons: [[TracePoint]] = []
    public var color: String?
    public var colorTolerance: Double?
    public var minLightness: Double?
    public var maxLightness: Double?
    public init() {}
}

/// The pressure along each stroke: ramp up from `start` to `peak`, hold, taper to `end`.
public struct TracePressure: Sendable {
    public var start: Double?
    public var peak: Double?
    public var end: Double?
    public var ramp: Double?
    public var taper: Double?
    public init() {}
}

/// `TraceOptions` of the TS core; nil means the same default.
public struct TraceOptions: Sendable {
    public var mode = "flow"
    public var rect: GuideRect
    public var canvasWidth: Double
    public var canvasHeight: Double
    public var mask = TraceMask()
    public var spacing: Double?
    public var length: Double?
    public var minLength: Double?
    public var step: Double?
    public var colorTolerance: Double?
    public var angle: Double?
    public var minCoherence: Double?
    public var wobble: Double?
    public var hueJitter: Double?
    public var valueJitter: Double?
    public var warm: Double?
    public var lighten: Double?
    public var color: String?
    public var simplify: Double?
    public var saturation: Double?
    public var pressure = TracePressure()
    public var speed: Double?
    public var edgeThreshold: Double?
    public var tolerance: Double?
    public var maxStrokes: Int?
    public var seed: Double?
    public init(rect: GuideRect, canvasWidth: Double, canvasHeight: Double) {
        self.rect = rect
        self.canvasWidth = canvasWidth
        self.canvasHeight = canvasHeight
    }
}

public struct TracedPoint: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var pressure: Double
    public var t: Double
}

public struct TracedStroke: Equatable, Sendable {
    public var points: [TracedPoint]
    public var color: String
    var json: JSONValue {
        ["points": .array(points.map { ["x": .number($0.x), "y": .number($0.y), "pressure": .number($0.pressure), "t": .number($0.t)] }), "color": .string(color)]
    }
}

public struct TraceResult: Sendable {
    public var strokes: [TracedStroke]
    public var count: Int
    /// How many seeds (flow / fixed-angle) or outlines (contours) there were to grow from.
    public var candidates: Int
    /// More strokes could have been made but maxStrokes or the point limit was reached.
    public var truncated: Bool
}

/// The analysed image: simplified colour, Lab, the structure tensor and edges, at work resolution.
public final class TraceField: @unchecked Sendable {
    public let width: Int
    public let height: Int
    /// The size of the image it was made from.
    public let imageWidth: Int
    public let imageHeight: Int
    let rgb: [Double]
    let lab: [Double]
    let solid: [UInt8]
    let jxx: [Double]
    let jxy: [Double]
    let jyy: [Double]
    let gx: [Double]
    let gy: [Double]
    init(width: Int, height: Int, imageWidth: Int, imageHeight: Int, rgb: [Double], lab: [Double], solid: [UInt8], jxx: [Double], jxy: [Double], jyy: [Double], gx: [Double], gy: [Double]) {
        self.width = width
        self.height = height
        self.imageWidth = imageWidth
        self.imageHeight = imageHeight
        self.rgb = rgb
        self.lab = lab
        self.solid = solid
        self.jxx = jxx
        self.jxy = jxy
        self.jyy = jyy
        self.gx = gx
        self.gy = gy
    }
}

/// The fields `trace_image_strokes` analysed, by image source and simplify settings (a few at most).
final class TraceFieldCache {
    private var entries: [(key: String, field: TraceField)] = []
    func get(_ key: String) -> TraceField? { entries.first { $0.key == key }?.field }
    func set(_ key: String, _ field: TraceField) {
        entries.removeAll { $0.key == key }
        entries.append((key, field))
        if entries.count > 4 { entries.removeFirst() }
    }
}

@inline(__always) private func r2(_ v: Double) -> Double { JS.floor(v * 100 + 0.5) / 100 }
@inline(__always) private func r3(_ v: Double) -> Double { JS.floor(v * 1000 + 0.5) / 1000 }
@inline(__always) private func r1(_ v: Double) -> Double { JS.floor(v * 10 + 0.5) / 10 }
@inline(__always) private func clampD(_ v: Double, _ lo: Double, _ hi: Double) -> Double { v < lo ? lo : v > hi ? hi : v }

/// sRGB 0..255 → Lab, rounded to 0.01 (`traceLab`).
public func traceLab(_ r: Double, _ g: Double, _ b: Double) -> (Double, Double, Double) {
    func lin(_ c: Double) -> Double {
        let s = c / 255
        return s <= 0.04045 ? s / 12.92 : Foundation.pow((s + 0.055) / 1.055, 2.4)
    }
    let R = lin(r), G = lin(g), B = lin(b)
    let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047
    let Y = R * 0.2126 + G * 0.7152 + B * 0.0722
    let Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883
    func f(_ t: Double) -> Double { t > 0.008856 ? JS.cbrt(t) : 7.787 * t + 16.0 / 116.0 }
    let fx = f(X), fy = f(Y), fz = f(Z)
    return (r2(116 * fy - 16), r2(500 * (fx - fy)), r2(200 * (fy - fz)))
}

private func hexRgb(_ hex: String) -> (Double, Double, Double) {
    let n = Int(hex.dropFirst(), radix: 16) ?? 0
    return (Double((n >> 16) & 255), Double((n >> 8) & 255), Double(n & 255))
}

private func rgbHex(_ r: Double, _ g: Double, _ b: Double) -> String {
    func c(_ v: Double) -> String {
        let s = String(Int(JS.floor(clampD(v, 0, 255) + 0.5)), radix: 16)
        return s.count < 2 ? "0" + s : s
    }
    return "#\(c(r))\(c(g))\(c(b))"
}

/// 1-D binomial [1 4 6 4 1] / 16 along x then y, edges clamped.
private func binomial5(_ src: [Double], _ w: Int, _ h: Int) -> [Double] {
    var tmp = [Double](repeating: 0, count: w * h)
    var out = [Double](repeating: 0, count: w * h)
    src.withUnsafeBufferPointer { s in
        tmp.withUnsafeMutableBufferPointer { t in
            for y in 0..<h {
                let row = y * w
                for x in 0..<w {
                    let a = s[row + (x - 2 < 0 ? 0 : x - 2)]
                    let b = s[row + (x - 1 < 0 ? 0 : x - 1)]
                    let c = s[row + x]
                    let d = s[row + (x + 1 > w - 1 ? w - 1 : x + 1)]
                    let e = s[row + (x + 2 > w - 1 ? w - 1 : x + 2)]
                    t[row + x] = (a + 4 * b + 6 * c + 4 * d + e) / 16
                }
            }
        }
    }
    tmp.withUnsafeBufferPointer { t in
        out.withUnsafeMutableBufferPointer { o in
            for y in 0..<h {
                let ya = (y - 2 < 0 ? 0 : y - 2) * w, yb = (y - 1 < 0 ? 0 : y - 1) * w, yc = y * w
                let yd = (y + 1 > h - 1 ? h - 1 : y + 1) * w, ye = (y + 2 > h - 1 ? h - 1 : y + 2) * w
                for x in 0..<w { o[yc + x] = (t[ya + x] + 4 * t[yb + x] + 6 * t[yc + x] + 4 * t[yd + x] + t[ye + x]) / 16 }
            }
        }
    }
    return out
}

private let BINOMIAL: [Double] = [1, 4, 6, 4, 1]

/// Analyses an image for tracing (`traceField`). Cache it per image.
public func traceField(_ image: PixelImage, simplify: Double? = nil, saturation: Double? = nil) -> TraceField {
    let sw = image.width, sh = image.height
    let k = Swift.min(1, Double(TRACE_WORK_SIDE) / Double(Swift.max(sw, sh)))
    let w = Swift.max(1, Int(JS.floor(Double(sw) * k + 0.5))), h = Swift.max(1, Int(JS.floor(Double(sh) * k + 0.5)))
    let n = w * h
    var rgb = [Double](repeating: 0, count: n * 3)
    var solid = [UInt8](repeating: 0, count: n)
    image.data.withUnsafeBufferPointer { src in
        for y in 0..<h {
            let y0 = (y * sh) / h, y1 = Swift.max(y0 + 1, ((y + 1) * sh) / h)
            for x in 0..<w {
                let x0 = (x * sw) / w, x1 = Swift.max(x0 + 1, ((x + 1) * sw) / w)
                var r = 0.0, g = 0.0, b = 0.0, a = 0.0
                for v in y0..<y1 {
                    for u in x0..<x1 {
                        let i = (v * sw + u) * 4
                        let al = Double(src[i + 3])
                        r += Double(src[i]) * al
                        g += Double(src[i + 1]) * al
                        b += Double(src[i + 2]) * al
                        a += al
                    }
                }
                let o = y * w + x
                let count = Double((x1 - x0) * (y1 - y0))
                if a > 0 {
                    rgb[o * 3] = r / a
                    rgb[o * 3 + 1] = g / a
                    rgb[o * 3 + 2] = b / a
                }
                solid[o] = a / count >= 128 ? 1 : 0
            }
        }
    }
    let passes = Int(clampD(JS.floor(simplify ?? 2), 0, 6))
    let sigma2 = 48.0 * 48.0 * 3.0
    for _ in 0..<passes { rgb = bilateralPass(rgb, w, h, sigma2) }
    let sat = saturation ?? 1.15
    var lab = [Double](repeating: 0, count: n * 3)
    var grey = [Double](repeating: 0, count: n)
    for i in 0..<n {
        let o = i * 3
        let r = rgb[o], g = rgb[o + 1], b = rgb[o + 2]
        let l = r * 0.299 + g * 0.587 + b * 0.114
        let nr = clampD(l + (r - l) * sat, 0, 255), ng = clampD(l + (g - l) * sat, 0, 255), nb = clampD(l + (b - l) * sat, 0, 255)
        rgb[o] = nr
        rgb[o + 1] = ng
        rgb[o + 2] = nb
        let L = traceLab(nr, ng, nb)
        lab[o] = L.0
        lab[o + 1] = L.1
        lab[o + 2] = L.2
        grey[i] = nr * 0.299 + ng * 0.587 + nb * 0.114
    }
    let blurred = binomial5(grey, w, h)
    var gx = [Double](repeating: 0, count: n), gy = [Double](repeating: 0, count: n)
    var jxx = [Double](repeating: 0, count: n), jxy = [Double](repeating: 0, count: n), jyy = [Double](repeating: 0, count: n)
    for y in 0..<h {
        let ya = (y - 1 < 0 ? 0 : y - 1) * w, yb = y * w, yc = (y + 1 > h - 1 ? h - 1 : y + 1) * w
        for x in 0..<w {
            let xa = x - 1 < 0 ? 0 : x - 1, xc = x + 1 > w - 1 ? w - 1 : x + 1
            let tl = blurred[ya + xa], tc = blurred[ya + x], tr = blurred[ya + xc]
            let ml = blurred[yb + xa], mr = blurred[yb + xc]
            let bl = blurred[yc + xa], bc = blurred[yc + x], br = blurred[yc + xc]
            let sx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) / 8
            let sy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) / 8
            let i = yb + x
            gx[i] = sx
            gy[i] = sy
            jxx[i] = sx * sx
            jxy[i] = sx * sy
            jyy[i] = sy * sy
        }
    }
    for _ in 0..<3 {
        jxx = binomial5(jxx, w, h)
        jxy = binomial5(jxy, w, h)
        jyy = binomial5(jyy, w, h)
    }
    return TraceField(width: w, height: h, imageWidth: sw, imageHeight: sh, rgb: rgb, lab: lab, solid: solid, jxx: jxx, jxy: jxy, jyy: jyy, gx: gx, gy: gy)
}

/// One edge-preserving pass: binomial in space, (1 − d²/σ²)₊ in colour.
@inline(never)
private func bilateralPass(_ rgb: [Double], _ w: Int, _ h: Int, _ sigma2: Double) -> [Double] {
    var next = [Double](repeating: 0, count: w * h * 3)
    rgb.withUnsafeBufferPointer { src in
        next.withUnsafeMutableBufferPointer { dst in
            for y in 0..<h {
                for x in 0..<w {
                    let o = (y * w + x) * 3
                    let cr = src[o], cg = src[o + 1], cb = src[o + 2]
                    var sr = 0.0, sg = 0.0, sb = 0.0, sw2 = 0.0
                    for dy in -2...2 {
                        let yy = y + dy < 0 ? 0 : y + dy > h - 1 ? h - 1 : y + dy
                        for dx in -2...2 {
                            let xx = x + dx < 0 ? 0 : x + dx > w - 1 ? w - 1 : x + dx
                            let q = (yy * w + xx) * 3
                            let dr = src[q] - cr, dg = src[q + 1] - cg, db = src[q + 2] - cb
                            let range = 1 - (dr * dr + dg * dg + db * db) / sigma2
                            if range <= 0 { continue }
                            let wt = BINOMIAL[dy + 2] * BINOMIAL[dx + 2] * range
                            sr += src[q] * wt
                            sg += src[q + 1] * wt
                            sb += src[q + 2] * wt
                            sw2 += wt
                        }
                    }
                    dst[o] = sr / sw2
                    dst[o + 1] = sg / sw2
                    dst[o + 2] = sb / sw2
                }
            }
        }
    }
    return next
}

/// Even-odd point in polygon.
private func inPolygon(_ px: Double, _ py: Double, _ poly: [TracePoint]) -> Bool {
    var inside = false
    var j = poly.count - 1
    for i in 0..<poly.count {
        let a = poly[i], b = poly[j]
        if (a.y > py) != (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x { inside = !inside }
        j = i
    }
    return inside
}

/// The runs of a polyline that are inside, split where it leaves (never joined across a gap).
public func splitRuns(_ pts: [TracePoint], _ inside: (Double, Double) -> Bool) -> [[TracePoint]] {
    var runs: [[TracePoint]] = []
    var run: [TracePoint] = []
    for p in pts {
        if inside(p.x, p.y) { run.append(p) } else if !run.isEmpty {
            runs.append(run)
            run = []
        }
    }
    if !run.isEmpty { runs.append(run) }
    return runs
}

/// The state a trace shares between its steps (the closures of the TS `traceStrokes`).
private final class TraceRun {
    let field: TraceField
    let o: TraceOptions
    let fw: Int, fh: Int
    let sx: Double, sy: Double
    let step: Double
    let polygons: [[TracePoint]]
    let boxes: [(Double, Double, Double, Double)]
    var pixelIn: [UInt8]
    let hueJitter: Double, valueJitter: Double, warm: Double, lighten: Double
    let fixed: (Double, Double, Double)?
    let pStart: Double, pPeak: Double, pEnd: Double, ramp: Double, taper: Double, speed: Double
    let seed: UInt32
    let maxStrokes: Int
    var strokes: [TracedStroke] = []
    var points = 0
    var truncated = false

    init(_ field: TraceField, _ o: TraceOptions) {
        self.field = field
        self.o = o
        fw = field.width
        fh = field.height
        sx = o.rect.width / Double(fw)
        sy = o.rect.height / Double(fh)
        step = o.step ?? 3
        polygons = o.mask.polygons
        boxes = polygons.map { poly in
            var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
            for p in poly {
                if p.x < x0 { x0 = p.x }
                if p.y < y0 { y0 = p.y }
                if p.x > x1 { x1 = p.x }
                if p.y > y1 { y1 = p.y }
            }
            return (x0, y0, x1, y1)
        }
        hueJitter = o.hueJitter ?? 0
        valueJitter = o.valueJitter ?? 0
        warm = o.warm ?? 0
        lighten = o.lighten ?? 0
        fixed = o.color.map(hexRgb)
        pStart = o.pressure.start ?? 0.35
        pPeak = o.pressure.peak ?? 1
        pEnd = o.pressure.end ?? 0.15
        ramp = o.pressure.ramp ?? 0.2
        taper = o.pressure.taper ?? 0.3
        speed = o.speed ?? 600
        seed = JS.u32(o.seed ?? 1)
        maxStrokes = Swift.min(MAX_TRACE_STROKES, o.maxStrokes ?? MAX_TRACE_STROKES)
        pixelIn = [UInt8](repeating: 0, count: fw * fh)
        let maskLab = o.mask.color.map { c -> (Double, Double, Double) in
            let rgb = hexRgb(c)
            return traceLab(rgb.0, rgb.1, rgb.2)
        }
        let tol = o.mask.colorTolerance ?? 20
        let maskTol2 = tol * tol
        let minL = o.mask.minLightness ?? 0, maxL = o.mask.maxLightness ?? 100
        for i in 0..<(fw * fh) {
            if field.solid[i] == 0 { continue }
            let L = field.lab[i * 3]
            if L < minL || L > maxL { continue }
            if let m = maskLab {
                let da = L - m.0, db = field.lab[i * 3 + 1] - m.1, dc = field.lab[i * 3 + 2] - m.2
                if da * da + db * db + dc * dc > maskTol2 { continue }
            }
            pixelIn[i] = 1
        }
    }

    /// The work pixel under a document point, or -1 outside the image.
    func pixelAt(_ x: Double, _ y: Double) -> Int {
        let u = JS.floor((x - o.rect.x) / sx), v = JS.floor((y - o.rect.y) / sy)
        if u < 0 || v < 0 || u >= Double(fw) || v >= Double(fh) { return -1 }
        return Int(v) * fw + Int(u)
    }

    func inside(_ x: Double, _ y: Double) -> Bool {
        if !(x >= 0 && y >= 0 && x < o.canvasWidth && y < o.canvasHeight) { return false }
        let i = pixelAt(x, y)
        if i < 0 || pixelIn[i] == 0 { return false }
        if polygons.isEmpty { return true }
        for p in 0..<polygons.count {
            let b = boxes[p]
            if x < b.0 || x > b.2 || y < b.1 || y > b.3 { continue }
            if inPolygon(x, y, polygons[p]) { return true }
        }
        return false
    }

    func strokeColor(_ i: Int, _ rnd: inout MarblingRandom) -> String {
        let j1 = rnd.next() * 2 - 1, j2 = rnd.next() * 2 - 1
        var r = fixed?.0 ?? field.rgb[i * 3], g = fixed?.1 ?? field.rgb[i * 3 + 1], b = fixed?.2 ?? field.rgb[i * 3 + 2]
        if hueJitter != 0 || valueJitter != 0 {
            let mx = Swift.max(r, g, b), mn = Swift.min(r, g, b), d = mx - mn
            var hue = 0.0
            if d > 0 {
                if mx == r { hue = ((g - b) / d) * 60 } else if mx == g { hue = ((b - r) / d) * 60 + 120 } else { hue = ((r - g) / d) * 60 + 240 }
            }
            let s = mx > 0 ? d / mx : 0
            var v = mx
            hue += j1 * hueJitter
            hue = hue - JS.floor(hue / 360) * 360
            if hue >= 360 { hue -= 360 }
            v = clampD(v * (1 + j2 * valueJitter), 0, 255)
            let c = v * s
            let hp = hue / 60
            let sector = JS.floor(hp)
            let f = hp - sector
            let p = v - c, q = v - c * f, t = v - c * (1 - f)
            switch sector {
            case 0: (r, g, b) = (v, t, p)
            case 1: (r, g, b) = (q, v, p)
            case 2: (r, g, b) = (p, v, t)
            case 3: (r, g, b) = (p, q, v)
            case 4: (r, g, b) = (t, p, v)
            default: (r, g, b) = (v, p, q)
            }
        }
        if warm != 0 {
            r = clampD(r + warm * 24, 0, 255)
            b = clampD(b - warm * 24, 0, 255)
        }
        if lighten != 0 {
            r = r + (255 - r) * lighten
            g = g + (255 - g) * lighten
            b = b + (255 - b) * lighten
        }
        return rgbHex(r, g, b)
    }

    /// Points with pressure and timing along a polyline of document points.
    func finish(_ pts: [TracePoint]) -> [TracedPoint] {
        var dist = [0.0]
        for i in 1..<Swift.max(1, pts.count) {
            let dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y
            dist.append(dist[i - 1] + (dx * dx + dy * dy).squareRoot())
        }
        let total = dist[dist.count - 1]
        return pts.enumerated().map { i, p in
            let u = total > 0 ? dist[i] / total : 0
            var pressure = pPeak
            if ramp > 0 && u < ramp { pressure = pStart + (pPeak - pStart) * (u / ramp) } else if taper > 0 && u > 1 - taper { pressure = pEnd + (pPeak - pEnd) * ((1 - u) / taper) }
            return TracedPoint(x: r2(p.x), y: r2(p.y), pressure: r3(clampD(pressure, 0, 1)), t: r1((dist[i] / speed) * 1000))
        }
    }

    func push(_ pts: [TracePoint], _ colorPixel: Int, _ rnd: inout MarblingRandom) -> Bool {
        if strokes.count >= maxStrokes || points + pts.count > MAX_TRACE_POINTS {
            truncated = true
            return false
        }
        strokes.append(TracedStroke(points: finish(pts), color: strokeColor(colorPixel, &rnd)))
        points += pts.count
        return true
    }

    func strokeRandom(_ i: Int) -> MarblingRandom { MarblingRandom(seed: seed &+ (UInt32(truncatingIfNeeded: i + 1) &* 0x9e37_79b9)) }
}

private func polyLength(_ pts: [TracePoint]) -> Double {
    var s = 0.0
    for i in 1..<Swift.max(1, pts.count) {
        let dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y
        s += (dx * dx + dy * dy).squareRoot()
    }
    return s
}

/// The strokes of a trace (`traceStrokes`). Pure: the same field, options and seed give the same strokes.
public func traceStrokes(_ field: TraceField, _ options: TraceOptions) -> TraceResult {
    let run = TraceRun(field, options)
    if options.mode == "contours" { return traceContourStrokes(run) }
    return traceFlowStrokes(run)
}

@inline(never)
private func traceContourStrokes(_ run: TraceRun) -> TraceResult {
    let o = run.o
    let minLength = o.minLength ?? run.step * 2
    let outlines = traceContours(run)
    let tol = o.tolerance ?? 1.5
    var runs: [[TracePoint]] = []
    for chain in outlines {
        let simple = douglasPeucker(chain, tol * tol)
        for r in splitRuns(resample(simple, run.step), run.inside) where r.count >= 2 && polyLength(r) >= minLength { runs.append(r) }
    }
    let order = runs.enumerated().map { (run: $0.element, i: $0.offset, len: polyLength($0.element)) }.sorted { a, b in a.len != b.len ? a.len > b.len : a.i < b.i }
    for (k, item) in order.enumerated() {
        let mid = item.run[item.run.count / 2]
        var rnd = run.strokeRandom(k)
        if !run.push(item.run, Swift.max(0, run.pixelAt(mid.x, mid.y)), &rnd) { break }
    }
    return TraceResult(strokes: run.strokes, count: run.strokes.count, candidates: order.count, truncated: run.truncated)
}

@inline(never)
private func traceFlowStrokes(_ run: TraceRun) -> TraceResult {
    let o = run.o, field = run.field
    let fw = run.fw, fh = run.fh, sx = run.sx, sy = run.sy
    let step = run.step
    let length = o.length ?? 60
    let minLength = o.minLength ?? step * 2
    let spacing = o.spacing ?? 12
    var rnd = MarblingRandom(seed: run.seed)
    let x0 = Swift.max(0, o.rect.x), y0 = Swift.max(0, o.rect.y)
    let x1 = Swift.min(o.canvasWidth, o.rect.x + o.rect.width), y1 = Swift.min(o.canvasHeight, o.rect.y + o.rect.height)
    var seeds: [TracePoint] = []
    var gy = 0
    while y0 + Double(gy) * spacing < y1 {
        var gx = 0
        while x0 + Double(gx) * spacing < x1 {
            let px = x0 + (Double(gx) + rnd.next()) * spacing, py = y0 + (Double(gy) + rnd.next()) * spacing
            if run.inside(px, py) { seeds.append(TracePoint(x: px, y: py)) }
            gx += 1
        }
        gy += 1
    }
    var i = seeds.count - 1
    while i > 0 {
        let j = Int(JS.floor(rnd.next() * Double(i + 1)))
        seeds.swapAt(i, j)
        i -= 1
    }
    let angle = ((o.angle ?? 0) * Double.pi) / 180
    var ax = JS.cos(angle), ay = JS.sin(angle)
    if abs(ax) < 1e-12 { ax = 0 }
    if abs(ay) < 1e-12 { ay = 0 }
    let minCoherence = o.minCoherence ?? 0.12
    let wobble = o.wobble ?? 0
    let tol2 = (o.colorTolerance ?? 18) * (o.colorTolerance ?? 18)
    let flow = o.mode == "flow"
    func fieldDir(_ x: Double, _ y: Double) -> TracePoint? {
        let fx = clampD((x - o.rect.x) / sx - 0.5, 0, Double(fw - 1)), fy = clampD((y - o.rect.y) / sy - 0.5, 0, Double(fh - 1))
        let u0 = Int(JS.floor(fx)), v0 = Int(JS.floor(fy))
        let u1 = u0 + 1 > fw - 1 ? fw - 1 : u0 + 1, v1 = v0 + 1 > fh - 1 ? fh - 1 : v0 + 1
        let tu = fx - Double(u0), tv = fy - Double(v0)
        let i00 = v0 * fw + u0, i10 = v0 * fw + u1, i01 = v1 * fw + u0, i11 = v1 * fw + u1
        let w00 = (1 - tu) * (1 - tv), w10 = tu * (1 - tv), w01 = (1 - tu) * tv, w11 = tu * tv
        let a = field.jxx[i00] * w00 + field.jxx[i10] * w10 + field.jxx[i01] * w01 + field.jxx[i11] * w11
        let b = field.jxy[i00] * w00 + field.jxy[i10] * w10 + field.jxy[i01] * w01 + field.jxy[i11] * w11
        let c = field.jyy[i00] * w00 + field.jyy[i10] * w10 + field.jyy[i01] * w01 + field.jyy[i11] * w11
        let d = a - c
        let r = (d * d + 4 * b * b).squareRoot()
        if !(a + c > 1e-9) || !(r > 0) || r / (a + c) < minCoherence { return nil }
        let cos2 = d / r
        let cs = clampD((1 + cos2) / 2, 0, 1).squareRoot()
        let sn = clampD((1 - cos2) / 2, 0, 1).squareRoot() * (b < 0 ? -1 : 1)
        let ex = -sn * sx, ey = cs * sy
        let len = (ex * ex + ey * ey).squareRoot()
        return TracePoint(x: ex / len, y: ey / len)
    }
    func grow(_ start: TracePoint, _ dir: TracePoint, _ budget: Double, _ seedLab: Int, _ rnd2: inout MarblingRandom) -> [TracePoint] {
        var out: [TracePoint] = []
        var px = start.x, py = start.y, prevX = dir.x, prevY = dir.y, len = 0.0
        while len + step <= budget {
            var dx = prevX, dy = prevY
            if flow, let f = fieldDir(px, py) {
                dx = f.x
                dy = f.y
                if dx * prevX + dy * prevY < 0 {
                    dx = -dx
                    dy = -dy
                }
            }
            if wobble > 0 {
                let nrm = (rnd2.next() * 2 - 1) * wobble
                let wx = dx - dy * nrm, wy = dy + dx * nrm
                let l = (wx * wx + wy * wy).squareRoot()
                dx = wx / l
                dy = wy / l
            }
            let qx = px + dx * step, qy = py + dy * step
            if !run.inside(qx, qy) { break }
            let qi = run.pixelAt(qx, qy)
            let la = field.lab[qi * 3] - field.lab[seedLab * 3], lb = field.lab[qi * 3 + 1] - field.lab[seedLab * 3 + 1], lc = field.lab[qi * 3 + 2] - field.lab[seedLab * 3 + 2]
            if la * la + lb * lb + lc * lc > tol2 { break }
            out.append(TracePoint(x: qx, y: qy))
            len += step
            px = qx
            py = qy
            prevX = dx
            prevY = dy
        }
        return out
    }
    for (s, p) in seeds.enumerated() {
        let si = run.pixelAt(p.x, p.y)
        let dir = flow ? (fieldDir(p.x, p.y) ?? TracePoint(x: ax, y: ay)) : TracePoint(x: ax, y: ay)
        var rnd2 = run.strokeRandom(s)
        let forward = grow(p, dir, length / 2, si, &rnd2)
        let backward = grow(p, TracePoint(x: -dir.x, y: -dir.y), length - Double(forward.count) * step, si, &rnd2)
        var pts = Array(backward.reversed()) + [p] + forward
        if pts.count < 2 || Double(pts.count - 1) * step < minLength { continue }
        let first = pts[0], last = pts[pts.count - 1]
        if last.x < first.x || (last.x == first.x && last.y < first.y) { pts.reverse() }
        if !run.push(pts, si, &rnd2) { break }
    }
    return TraceResult(strokes: run.strokes, count: run.strokes.count, candidates: seeds.count, truncated: run.truncated)
}

/// Douglas–Peucker with a squared tolerance.
private func douglasPeucker(_ pts: [TracePoint], _ tol2: Double) -> [TracePoint] {
    if pts.count < 3 { return pts }
    var keep = [Bool](repeating: false, count: pts.count)
    keep[0] = true
    keep[pts.count - 1] = true
    var stack: [(Int, Int)] = [(0, pts.count - 1)]
    while let (a, b) = stack.popLast() {
        let A = pts[a], B = pts[b]
        let vx = B.x - A.x, vy = B.y - A.y
        let len2 = vx * vx + vy * vy
        var best = -1, bestD = tol2
        for i in (a + 1)..<Swift.max(a + 1, b) {
            let wx = pts[i].x - A.x, wy = pts[i].y - A.y
            let d2: Double
            if len2 == 0 { d2 = wx * wx + wy * wy } else {
                let cr = vx * wy - vy * wx
                d2 = (cr * cr) / len2
            }
            if d2 > bestD {
                bestD = d2
                best = i
            }
        }
        if best >= 0 {
            keep[best] = true
            stack.append((best, b))
            stack.append((a, best))
        }
    }
    return pts.enumerated().filter { keep[$0.offset] }.map(\.element)
}

/// Points every `step` px along a polyline (its ends kept).
private func resample(_ pts: [TracePoint], _ step: Double) -> [TracePoint] {
    if pts.count < 2 { return pts }
    var out = [pts[0]]
    var carry = 0.0
    for i in 1..<pts.count {
        let a = pts[i - 1], b = pts[i]
        let dx = b.x - a.x, dy = b.y - a.y
        let seg = (dx * dx + dy * dy).squareRoot()
        var at = step - carry
        while at <= seg {
            out.append(TracePoint(x: a.x + (dx * at) / seg, y: a.y + (dy * at) / seg))
            at += step
        }
        carry = seg - (at - step)
    }
    let last = pts[pts.count - 1], tail = out[out.count - 1]
    if tail.x != last.x || tail.y != last.y { out.append(last) }
    return out
}

private let TAN_22_5 = 0.41421356237309503
/// 8-neighbour offsets, the 4 sides first.
private let NEIGHBOURS: [(Int, Int)] = [(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (-1, -1), (1, -1)]

/// Canny edges inside the mask, chained into polylines of document points (work-pixel centres).
@inline(never)
private func traceContours(_ run: TraceRun) -> [[TracePoint]] {
    let field = run.field, o = run.o
    let w = field.width, h = field.height, n = w * h
    let sx = o.rect.width / Double(w), sy = o.rect.height / Double(h)
    func centre(_ i: Int) -> TracePoint { TracePoint(x: o.rect.x + (Double(i % w) + 0.5) * sx, y: o.rect.y + (Double(i / w) + 0.5) * sy) }
    var allowed = [UInt8](repeating: 0, count: n)
    var mag = [Double](repeating: 0, count: n)
    var maxMag = 0.0
    for i in 0..<n {
        if run.pixelIn[i] == 0 { continue }
        let c = centre(i)
        if !run.inside(c.x, c.y) { continue }
        allowed[i] = 1
        let m = (field.gx[i] * field.gx[i] + field.gy[i] * field.gy[i]).squareRoot()
        mag[i] = m
        if m > maxMag { maxMag = m }
    }
    if !(maxMag > 0) { return [] }
    let high = (o.edgeThreshold ?? 0.3) * maxMag, low = high * 0.5
    var thin = [Double](repeating: 0, count: n)
    func at(_ x: Int, _ y: Int) -> Double { x < 0 || y < 0 || x >= w || y >= h ? 0 : mag[y * w + x] }
    for y in 0..<h {
        for x in 0..<w {
            let i = y * w + x
            let m = mag[i]
            if allowed[i] == 0 || m < low { continue }
            let gxv = field.gx[i], gyv = field.gy[i]
            let ax = abs(gxv), ay = abs(gyv)
            let a: Double, b: Double
            if ay <= ax * TAN_22_5 { (a, b) = (at(x - 1, y), at(x + 1, y)) } else if ax <= ay * TAN_22_5 { (a, b) = (at(x, y - 1), at(x, y + 1)) } else if gxv * gyv > 0 { (a, b) = (at(x - 1, y - 1), at(x + 1, y + 1)) } else { (a, b) = (at(x + 1, y - 1), at(x - 1, y + 1)) }
            if m > a && m >= b { thin[i] = m }
        }
    }
    var edge = [UInt8](repeating: 0, count: n)
    var stack: [Int] = []
    for i in 0..<n {
        if thin[i] < high || edge[i] != 0 { continue }
        edge[i] = 1
        stack.append(i)
        while let j = stack.popLast() {
            let x = j % w, y = j / w
            for (dx, dy) in NEIGHBOURS {
                let xx = x + dx, yy = y + dy
                if xx < 0 || yy < 0 || xx >= w || yy >= h { continue }
                let k = yy * w + xx
                if edge[k] == 0 && thin[k] >= low {
                    edge[k] = 1
                    stack.append(k)
                }
            }
        }
    }
    func degree(_ j: Int) -> Int {
        let x = j % w, y = j / w
        var d = 0
        for (dx, dy) in NEIGHBOURS {
            let xx = x + dx, yy = y + dy
            if xx >= 0 && yy >= 0 && xx < w && yy < h && edge[yy * w + xx] != 0 { d += 1 }
        }
        return d
    }
    var used = [UInt8](repeating: 0, count: n)
    var chains: [[TracePoint]] = []
    func walk(_ start: Int) {
        var chain: [TracePoint] = []
        var j = start
        while true {
            used[j] = 1
            chain.append(centre(j))
            let x = j % w, y = j / w
            var next = -1
            for (dx, dy) in NEIGHBOURS {
                let xx = x + dx, yy = y + dy
                if xx < 0 || yy < 0 || xx >= w || yy >= h { continue }
                let k = yy * w + xx
                if edge[k] != 0 && used[k] == 0 {
                    next = k
                    break
                }
            }
            if next < 0 { break }
            j = next
        }
        if chain.count >= 2 { chains.append(chain) }
    }
    for i in 0..<n where edge[i] != 0 && used[i] == 0 && degree(i) <= 1 { walk(i) }
    for i in 0..<n where edge[i] != 0 && used[i] == 0 { walk(i) }
    return chains
}

// MARK: - The controller and the tool

extension PaintEditorController {
    /**
     * Traces an image into painterly strokes (`trace_image_strokes`): the tracing image (default), a
     * PNG fitted to the canvas as `set_tracing_image` fits one (or placed at `rect`), or a layer's
     * paint. Returns the strokes, not paint. The image's analysis is cached per image.
     */
    @inline(never)
    public func traceImageStrokes(png: String? = nil, layerId: String? = nil, rect at: GuideRect? = nil, options settings: TraceOptions) throws -> (result: TraceResult, rect: GuideRect) {
        if png != nil && layerId != nil { throw PaintEditorError("Pass png or layerId, not both (neither traces the tracing image).") }
        if let at, !(at.width > 0 && at.height > 0 && [at.x, at.y, at.width, at.height].allSatisfy(\.isFinite)) { throw PaintEditorError("rect needs finite x and y and a width and height above 0.") }
        let width = Double(doc.canvas.width), height = Double(doc.canvas.height)
        let fieldKey = "\(jsText(settings.simplify ?? 2))|\(jsText(settings.saturation ?? 1.15))"
        let field: TraceField
        let rect: GuideRect
        if let layerId {
            if at != nil { throw PaintEditorError("rect is for png or the tracing image; a layer is traced where its paint is.") }
            _ = try requireLayer(layerId)
            let px = compositePixels(paper: false, layerIds: [layerId], wet: "dried")
            field = traceField(PixelImage(width: px.width, height: px.height, data: px.data), simplify: settings.simplify, saturation: settings.saturation)
            rect = GuideRect(x: 0, y: 0, width: width, height: height)
        } else {
            let src: String
            if let png {
                let p = png.trimmingCharacters(in: .whitespacesAndNewlines)
                if p.isEmpty { throw PaintEditorError("png is empty; pass a PNG as base64 or a data URL.") }
                src = p.hasPrefix("data:") ? p : "data:image/png;base64,\(p)"
            } else {
                guard let t = guides.tracing else { throw PaintEditorError("There is no tracing image to trace; pass png or layerId, or set one with set_tracing_image first.") }
                src = t.src
            }
            let key = "\(fieldKey)|\(src)"
            if let cached = traceFields.get(key) {
                field = cached
            } else {
                field = traceField(try decodeImage(src, png != nil ? "The image" : "Image"), simplify: settings.simplify, saturation: settings.saturation)
                traceFields.set(key, field)
            }
            if png != nil {
                let iw = Double(field.imageWidth), ih = Double(field.imageHeight)
                let k = Swift.min(width / iw, height / ih)
                rect = at ?? GuideRect(x: (width - iw * k) / 2, y: (height - ih * k) / 2, width: iw * k, height: ih * k)
            } else {
                rect = at ?? guides.tracing!.rect
            }
        }
        var o = settings
        o.rect = rect
        o.canvasWidth = width
        o.canvasHeight = height
        return (traceStrokes(field, o), rect)
    }
}

/// Reads `trace_image_strokes` arguments (already checked against the schema).
private func traceOptions(_ a: JSONObject) -> TraceOptions {
    var o = TraceOptions(rect: GuideRect(x: 0, y: 0, width: 1, height: 1), canvasWidth: 0, canvasHeight: 0)
    o.mode = a["mode"]?.stringValue ?? "flow"
    if let m = a["mask"]?.objectValue {
        o.mask.polygons = (m["polygons"]?.arrayValue ?? []).map { poly in (poly.arrayValue ?? []).map { TracePoint(x: $0.objectValue?["x"]?.numberValue ?? 0, y: $0.objectValue?["y"]?.numberValue ?? 0) } }
        o.mask.color = m["color"]?.stringValue
        o.mask.colorTolerance = m["colorTolerance"]?.numberValue
        o.mask.minLightness = m["minLightness"]?.numberValue
        o.mask.maxLightness = m["maxLightness"]?.numberValue
    }
    if let p = a["pressure"]?.objectValue {
        o.pressure.start = p["start"]?.numberValue
        o.pressure.peak = p["peak"]?.numberValue
        o.pressure.end = p["end"]?.numberValue
        o.pressure.ramp = p["ramp"]?.numberValue
        o.pressure.taper = p["taper"]?.numberValue
    }
    o.spacing = a["spacing"]?.numberValue
    o.length = a["length"]?.numberValue
    o.minLength = a["minLength"]?.numberValue
    o.step = a["step"]?.numberValue
    o.colorTolerance = a["colorTolerance"]?.numberValue
    o.angle = a["angle"]?.numberValue
    o.minCoherence = a["minCoherence"]?.numberValue
    o.wobble = a["wobble"]?.numberValue
    o.hueJitter = a["hueJitter"]?.numberValue
    o.valueJitter = a["valueJitter"]?.numberValue
    o.warm = a["warm"]?.numberValue
    o.lighten = a["lighten"]?.numberValue
    o.color = a["color"]?.stringValue
    o.simplify = a["simplify"]?.numberValue
    o.saturation = a["saturation"]?.numberValue
    o.speed = a["speed"]?.numberValue
    o.edgeThreshold = a["edgeThreshold"]?.numberValue
    o.tolerance = a["tolerance"]?.numberValue
    o.maxStrokes = a["maxStrokes"]?.numberValue.map { Int($0) }
    o.seed = a["seed"]?.numberValue
    return o
}

/// The handler of `trace_image_strokes` (`guide-tools.ts`).
func paintTraceHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["trace_image_strokes"] = { a in
        let at = a["rect"]?.objectValue.map { GuideRect(x: $0["x"]?.numberValue ?? 0, y: $0["y"]?.numberValue ?? 0, width: $0["width"]?.numberValue ?? 0, height: $0["height"]?.numberValue ?? 0) }
        let (r, rect) = try c.traceImageStrokes(png: a["png"]?.stringValue, layerId: a["layerId"]?.stringValue, rect: at, options: traceOptions(a))
        return [
            "strokes": .array(r.strokes.map(\.json)),
            "count": .number(Double(r.count)),
            "candidates": .number(Double(r.candidates)),
            "truncated": .bool(r.truncated),
            "mode": .string(a["mode"]?.stringValue ?? "flow"),
            "rect": rect.json,
        ]
    }
    return h
}
