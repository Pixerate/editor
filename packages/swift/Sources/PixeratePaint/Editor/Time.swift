import Foundation
import PixerateCore
import PixerateRaster

/**
 * Time paint (#829, `paint-editor/time.ts` and the controller's time section): an eraser with a
 * `time` facet brings the layer back to how it looked `depth` undo steps ago wherever it passes,
 * instead of taking paint away. The earlier state comes from the undo history; how much of it shows
 * is the eraser's own coverage, from the same stroke erased off an opaque copy of the layer.
 */

/// The most undo steps a time stroke reaches back.
public let MAX_TIME_DEPTH = 50

/// A time eraser's settings (engine form, every field present).
public struct TimeSettings: Equatable, Sendable {
    /// How many undo steps back it brings the layer, 1..50.
    public var depth: Int
    /// Whether pressure scales the depth.
    public var pressure: Bool

    public init(depth: Int = 5, pressure: Bool = true) {
        self.depth = depth
        self.pressure = pressure
    }

    public var json: JSONValue { ["depth": .number(Double(depth)), "pressure": .bool(pressure)] }
}

public let DEFAULT_TIME = TimeSettings()

/// Time settings with every field in range (`base` fills the missing ones).
public func normalizeTime(_ raw: JSONObject, _ base: TimeSettings = DEFAULT_TIME) -> TimeSettings {
    let d = raw["depth"]?.finite ?? Double(base.depth)
    let p: Bool
    if case .bool(let b)? = raw["pressure"] { p = b } else { p = base.pressure }
    return TimeSettings(depth: Int(JS.round(Swift.min(Double(MAX_TIME_DEPTH), Swift.max(1, d)))), pressure: p)
}

func readTime(_ raw: JSONValue?, _ base: TimeSettings?) -> TimeSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeTime(r, base ?? DEFAULT_TIME)
}

/// How many undo steps a stroke asks to go back: `depth`, scaled by mean pressure with `pressure`, at least 1.
public func timeDepth(_ t: TimeSettings, _ points: [PenPoint]) -> Int {
    if !t.pressure || points.isEmpty { return t.depth }
    var sum = 0.0
    for p in points { sum += p.pressure ?? 1 }
    return Swift.max(1, Int(JS.round(Double(t.depth) * sum / Double(points.count))))
}

/// What a time stroke reached, as its result reports it.
public struct TimeReach: Equatable, Sendable {
    public var depth: Int
    public var reached: Int
    /// The label of the oldest step it went back through (nil when it reached none).
    public var before: String?

    public var json: JSONValue { ["depth": .number(Double(depth)), "reached": .number(Double(reached)), "before": before.map { .string($0) } ?? .null] }
}

/// `current` with the earlier pixels blended in through the eraser's coverage, within `rect` (`timeComposite` in `time.ts`).
public func timeComposite(_ current: TiledSurface, _ offset: LayerOffset, _ mask: TiledSurface, _ earlier: TiledSurface?, _ earlierOffset: LayerOffset, _ rect: RasterRect) -> TiledSurface {
    if rect.width <= 0 || rect.height <= 0 { return current }
    let local = RasterRect(x: rect.x - offset.x, y: rect.y - offset.y, width: rect.width, height: rect.height)
    let cur = readRegion(current, local)
    let m = readRegion(mask, local)
    let old = earlier.map { readRegion($0, RasterRect(x: rect.x - earlierOffset.x, y: rect.y - earlierOffset.y, width: rect.width, height: rect.height)) } ?? [UInt8](repeating: 0, count: cur.count)
    var out = cur
    var changed = false
    var k = 0
    while k < cur.count {
        defer { k += 4 }
        let cover = 255 - Int(m[k + 3])
        if cover <= 0 { continue }
        let t = Double(cover) / 255
        let ca = Double(cur[k + 3])
        let oa = Double(old[k + 3])
        let a = ca + (oa - ca) * t
        if a <= 0 {
            out[k] = 0
            out[k + 1] = 0
            out[k + 2] = 0
            out[k + 3] = 0
        } else {
            for c in 0 ..< 3 {
                let pc = Double(cur[k + c]) * ca
                let po = Double(old[k + c]) * oa
                out[k + c] = JS.u8c((pc + (po - pc) * t) / a)
            }
            out[k + 3] = JS.u8c(a)
        }
        if out[k] != cur[k] || out[k + 1] != cur[k + 1] || out[k + 2] != cur[k + 2] || out[k + 3] != cur[k + 3] { changed = true }
    }
    return changed ? writeRegion(current, local, out) : current
}

// MARK: - Controller

extension PaintEditorController {
    /**
     * What a time stroke leaves on layer `l` of `d` (the document before the stroke): the layer as it
     * is with the layer as it was `depth` undo steps back blended in through the eraser's coverage
     * (`timeSurface` in `controller.ts`).
     */
    func timeSurface(_ d: PaintDocumentState, _ l: RasterLayer, _ stroke: RecordedStroke) throws -> (surface: TiledSurface, reach: TimeReach) {
        let t = stroke.brush.time!
        let depth = timeDepth(t, stroke.points)
        let n = undoStack.count
        let reached = Swift.min(depth, n)
        let entry = reached > 0 ? undoStack[n - reached] : nil
        let reach = TimeReach(depth: depth, reached: reached, before: entry?.label)
        guard let entry else { return (l.pixelSurface, reach) }
        let width = d.canvas.width
        let height = d.canvas.height
        let opaque = solidSurface(4, RasterRect(x: -l.pixelOffset.x, y: -l.pixelOffset.y, width: width, height: height), 0xffffffff)
        let scratch = d.with { $0.layers = mapLayer(d.layers, l.id) { $0.withSurface(opaque) } }
        var i = PaintStrokeInit(layerId: l.id, color: nil, brush: nil, seed: stroke.seed, copies: stroke.copies ?? [])
        i.fixedBrush = normalizePaintBrush([:], stroke.brush)
        i.portalExits = []
        i.stencils = false
        i.maskStencils = stroke.stencils ?? []
        i.deposit = .some(nil)
        i.points = stroke.points
        let session = try sessionFor(scratch, i)
        _ = try session.push(stroke.points)
        let result = try session.end()
        guard let mask = session.surfaceAfter, let b = result.bounds else { return (l.pixelSurface, reach) }
        let was = findLayer(entry.before.layers, l.id)?.layer
        let earlier = was.flatMap { $0.isPixel ? $0 : nil }
        let x0 = Swift.max(0, b.x)
        let y0 = Swift.max(0, b.y)
        let rect = RasterRect(x: x0, y: y0, width: Swift.min(width, b.x + b.width) - x0, height: Swift.min(height, b.y + b.height) - y0)
        return (timeComposite(l.pixelSurface, l.pixelOffset, mask, earlier?.pixelSurface, earlier?.pixelOffset ?? LayerOffset(x: 0, y: 0), rect), reach)
    }
}
