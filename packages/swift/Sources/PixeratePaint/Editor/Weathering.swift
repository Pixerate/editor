import Foundation
import PixerateCore
import PixerateRaster

/**
 * Weathering paint (`paint-editor/weathering.ts`, #861, surface-aware deposit): paint that goes
 * where the surface under it lets it. A brush with the `weathering` facet weighs what each pixel it
 * touches is: `recess` (lower than the paint around it), `ridge` (higher) and `metal` (metallic
 * paint), read from the layer's thick-paint channels before the stroke. Each pixel keeps
 * `Π (1 − w + w · share)` of what the stroke changed there.
 *
 * Relief is the pixel's height minus the mean height in a (2·WEATHERING_RADIUS + 1)² box around it,
 * from integer sums, over WEATHERING_RELIEF height units for a full share. Integers and doubles with
 * + − × ÷, as the TypeScript does.
 */

public struct WeatheringSettings: Equatable, Sendable {
    /// How much the paint keeps to recesses (lower than the paint around them), 0..1 (default 1).
    public var recess: Double = 1
    /// How much it keeps to ridges and raised edges, 0..1 (default 0).
    public var ridge: Double = 0
    /// How much it keeps to metallic paint, 0..1 (default 0).
    public var metal: Double = 0

    public init(recess: Double = 1, ridge: Double = 0, metal: Double = 0) {
        self.recess = recess
        self.ridge = ridge
        self.metal = metal
    }

    public var json: JSONValue { ["recess": .number(recess), "ridge": .number(ridge), "metal": .number(metal)] }
}

public let DEFAULT_WEATHERING = WeatheringSettings()

/// The box radius of the local mean height, px.
public let WEATHERING_RADIUS = 4
/// Height units (0..255) above or below the local mean for a full ridge or recess share.
public let WEATHERING_RELIEF = 24.0

/// `Math.round(v * 10000) / 10000 || 0`.
private func wRound4(_ v: Double) -> Double {
    let r = JS.round(v * 10000) / 10000
    return r == 0 ? 0 : r
}

/// Weathering settings with defaults filled in and values clamped to 0..1.
public func normalizeWeathering(_ raw: JSONObject, _ base: WeatheringSettings = DEFAULT_WEATHERING) -> WeatheringSettings {
    WeatheringSettings(
        recess: wRound4(unitValue(raw["recess"], base.recess)),
        ridge: wRound4(unitValue(raw["ridge"], base.ridge)),
        metal: wRound4(unitValue(raw["metal"], base.metal))
    )
}

func readWeathering(_ raw: JSONValue?, _ base: WeatheringSettings?) -> WeatheringSettings? {
    guard let raw else { return base }
    if raw == .null { return nil }
    guard let r = raw.objectValue else { return base }
    return normalizeWeathering(r, base ?? DEFAULT_WEATHERING)
}

/// What a weathering stroke kept: the share of its paint the surface took (0..1).
public struct WeatheringReport: Equatable, Sendable {
    public var kept: Double

    public var json: JSONValue { ["kept": .number(kept)] }
}

/**
 * `after` (a stroke laid on `before`) with each changed pixel scaled by what the surface under it
 * takes (`thick`, the layer's channels before the stroke, layer px; none reads as flat and
 * non-metallic). Returns the surface and the share kept.
 */
public func applyWeathering(_ w: WeatheringSettings, _ before: TiledSurface, _ after: TiledSurface, _ thick: ThickChannels?) -> (surface: TiledSurface, report: WeatheringReport) {
    if before === after { return (after, WeatheringReport(kept: 1)) }
    let keys = changedTileKeys(before, after)
    if keys.isEmpty { return (after, WeatheringReport(kept: 1)) }
    // The changed area, padded for the mean box.
    var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
    for k in keys {
        let (tx, ty) = tileCoord(k)
        x0 = Swift.min(x0, tx * TILE)
        y0 = Swift.min(y0, ty * TILE)
        x1 = Swift.max(x1, tx * TILE + TILE)
        y1 = Swift.max(y1, ty * TILE + TILE)
    }
    let r = WEATHERING_RADIUS
    let rect = RasterRect(x: x0 - r, y: y0 - r, width: x1 - x0 + 2 * r, height: y1 - y0 + 2 * r)
    let usesRelief = w.recess > 0 || w.ridge > 0
    let heights: [UInt8]? = usesRelief && thick != nil ? readRegion(thick!.height, rect) : nil
    let material: [UInt8]? = w.metal > 0 && thick != nil ? readRegion(thick!.material, RasterRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)) : nil
    // Summed-area table of heights (integers), one row and column of zeros first.
    let sw = rect.width + 1
    var sat: [Double]? = nil
    if let heights {
        var t = [Double](repeating: 0, count: sw * (rect.height + 1))
        for y in 0 ..< rect.height {
            var row = 0.0
            for x in 0 ..< rect.width {
                row += Double(heights[y * rect.width + x])
                t[(y + 1) * sw + x + 1] = t[y * sw + x + 1] + row
            }
        }
        sat = t
    }
    let area = Double((2 * r + 1) * (2 * r + 1))
    let mw = x1 - x0
    let res = scaleStrokeChange(before, after) { x, y, _ in
        var keep = 1.0
        if usesRelief {
            var rel = 0.0
            if let heights, let sat {
                let cx = x - rect.x
                let cy = y - rect.y
                let sum = sat[(cy + r + 1) * sw + cx + r + 1] - sat[(cy - r) * sw + cx + r + 1] - sat[(cy + r + 1) * sw + cx - r] + sat[(cy - r) * sw + cx - r]
                let h = Double(heights[cy * rect.width + cx])
                rel = Swift.min(1, Swift.max(-1, (h - sum / area) / WEATHERING_RELIEF))
            }
            keep *= 1 - w.recess + w.recess * Swift.max(0, -rel)
            keep *= 1 - w.ridge + w.ridge * Swift.max(0, rel)
        }
        if w.metal > 0 {
            var m = 0.0
            if let material {
                let i = ((y - y0) * mw + (x - x0)) * 4
                m = material[i + 3] > 0 ? Double(material[i + 1]) / 255 : 0
            }
            keep *= 1 - w.metal + w.metal * m
        }
        return keep
    }
    return (res.surface, WeatheringReport(kept: res.load > 0 ? JS.round((res.kept / res.load) * 1000) / 1000 : 1))
}
