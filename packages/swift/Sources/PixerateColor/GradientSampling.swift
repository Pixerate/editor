import Foundation

public struct RawGradientSample: Equatable, Hashable, Sendable {
    public var offset: Double
    public var rgba: RgbaColor

    public init(offset: Double, rgba: RgbaColor) {
        self.offset = offset
        self.rgba = rgba
    }

    public init?(offset: Double, color: String) {
        guard let c = parseColor(color) else { return nil }
        self.offset = offset
        self.rgba = c
    }

    public init(offset: Double, bytes: (UInt8, UInt8, UInt8, UInt8)) {
        self.offset = offset
        self.rgba = RgbaColor(
            r: Double(bytes.0) / 255.0,
            g: Double(bytes.1) / 255.0,
            b: Double(bytes.2) / 255.0,
            a: Double(bytes.3) / 255.0
        )
    }
}

public struct SimplifiedGradientStops: Equatable, Hashable, Sendable {
    public var stops: [ColorGradientStop]
    public var maxError: Double

    public init(stops: [ColorGradientStop], maxError: Double) {
        self.stops = stops
        self.maxError = maxError
    }
}

public struct SampledLineGradient: Equatable, Hashable, Sendable {
    public var stops: [ColorGradientStop]
    public var angle: Double
    public var maxError: Double
    public var endPoint: ColorSamplePoint

    public init(stops: [ColorGradientStop], angle: Double, maxError: Double, endPoint: ColorSamplePoint) {
        self.stops = stops
        self.angle = angle
        self.maxError = maxError
        self.endPoint = endPoint
    }
}

private struct LabPoint {
    let t: Double
    let l: Double
    let a: Double
    let b: Double
    let alpha: Double
}

private func dist(_ p: LabPoint, _ q: LabPoint) -> Double {
    sqrt(pow(p.l - q.l, 2) + pow(p.a - q.a, 2) + pow(p.b - q.b, 2) + pow((p.alpha - q.alpha) * 0.5, 2))
}

private func lerpAt(_ a: LabPoint, _ b: LabPoint, _ t: Double) -> LabPoint {
    let u = b.t - a.t > 1e-9 ? (t - a.t) / (b.t - a.t) : 0.0
    return LabPoint(
        t: t,
        l: a.l + (b.l - a.l) * u,
        a: a.a + (b.a - a.a) * u,
        b: a.b + (b.b - a.b) * u,
        alpha: a.alpha + (b.alpha - a.alpha) * u
    )
}

private func worstSample(_ samples: [LabPoint], i0: Int, i1: Int) -> (index: Int, error: Double) {
    var index = -1
    var error = 0.0
    if i0 + 1 < i1 {
        for i in (i0 + 1)..<i1 {
            let e = dist(samples[i], lerpAt(samples[i0], samples[i1], samples[i].t))
            if e > error {
                error = e
                index = i
            }
        }
    }
    return (index, error)
}

public func fitGradientStops(
    _ samples: [RawGradientSample],
    tolerance: Double = 0.06,
    minStops: Int = 2,
    maxStops: Int = 5,
    smoothing: Int = 2
) -> SimplifiedGradientStops? {
    let clampedMin = max(2, minStops)
    let clampedMax = max(clampedMin, maxStops)
    let smooth = max(0, smoothing)

    let raw: [LabPoint] = samples
        .filter { $0.offset.isFinite }
        .map { s in
            let lab = rgbToOklab(s.rgba)
            return LabPoint(t: min(1.0, max(0.0, s.offset)), l: lab.l, a: lab.a, b: lab.b, alpha: min(1.0, max(0.0, s.rgba.a)))
        }
        .sorted { $0.t < $1.t }

    guard raw.count >= 2 else { return nil }

    let smoothed: [LabPoint] = raw.enumerated().map { i, s in
        let r = min(smooth, i, raw.count - 1 - i)
        var sl = 0.0, sa = 0.0, sb = 0.0, salpha = 0.0
        for j in (i - r)...(i + r) {
            sl += raw[j].l; sa += raw[j].a; sb += raw[j].b; salpha += raw[j].alpha
        }
        let denom = Double(2 * r + 1)
        return LabPoint(t: s.t, l: sl / denom, a: sa / denom, b: sb / denom, alpha: salpha / denom)
    }

    var at = [0, smoothed.count - 1]
    while at.count < clampedMax {
        var bestIndex = -1
        var bestError = 0.0
        for k in 0..<(at.count - 1) {
            let w = worstSample(smoothed, i0: at[k], i1: at[k + 1])
            if w.error > bestError {
                bestError = w.error
                bestIndex = w.index
            }
        }
        if bestIndex < 0 && at.count < clampedMin {
            var widestK = 0
            for j in 1..<(at.count - 1) {
                if at[j + 1] - at[j] > at[widestK + 1] - at[widestK] { widestK = j }
            }
            if at[widestK + 1] - at[widestK] > 1 {
                bestIndex = (at[widestK] + at[widestK + 1]) >> 1
                bestError = 0
            }
        }
        if bestIndex < 0 || (bestError <= tolerance && at.count >= clampedMin) { break }
        at.append(bestIndex)
        at.sort()
    }

    var k = 1
    while k + 1 < at.count && at.count > clampedMin {
        if worstSample(smoothed, i0: at[k - 1], i1: at[k + 1]).error <= tolerance {
            at.remove(at: k)
        } else {
            k += 1
        }
    }

    var maxErr = 0.0
    for idx in 0..<(at.count - 1) {
        maxErr = max(maxErr, worstSample(smoothed, i0: at[idx], i1: at[idx + 1]).error)
    }

    let stops: [ColorGradientStop] = at.enumerated().map { stopIdx, sampleIdx in
        let pt = smoothed[sampleIdx]
        let offset: Double = stopIdx == 0 ? 0.0 : (stopIdx == at.count - 1 ? 1.0 : (pt.t * 1000.0).rounded() / 1000.0)
        let rgb = oklabToRgb(OklabColor(l: pt.l, a: pt.a, b: pt.b, alpha: 1))
        let hex = formatHex(rgb)
        return ColorGradientStop(
            id: "s\(stopIdx + 1)",
            offset: offset,
            color: hex,
            alpha: (pt.alpha * 100.0).rounded() / 100.0,
            midpoint: 0.5
        )
    }

    return SimplifiedGradientStops(stops: stops, maxError: (maxErr * 10000.0).rounded() / 10000.0)
}

public func angleFromPointer(
    start: ColorSamplePoint,
    end: ColorSamplePoint,
    snapStep: Double? = nil
) -> Double {
    var deg = (atan2(end.y - start.y, end.x - start.x) * 180.0 / .pi + 90.0)
        .truncatingRemainder(dividingBy: 360.0)
    if deg < 0 { deg += 360.0 }
    if let step = snapStep, step > 0 {
        deg = ((deg / step).rounded() * step).truncatingRemainder(dividingBy: 360.0)
        if deg < 0 { deg += 360.0 }
    }
    return deg.rounded()
}

public func sampleGradientFromLine(
    start: ColorSamplePoint,
    end: ColorSamplePoint,
    sampleCount: Int = 32,
    tolerance: Double = 0.06,
    minStops: Int = 2,
    maxStops: Int = 5,
    smoothing: Int = 2,
    snapStep: Double? = nil,
    readPixel: (ColorSamplePoint) -> RgbaColor?
) -> SampledLineGradient? {
    let count = max(2, sampleCount)
    let length = hypot(end.x - start.x, end.y - start.y)
    guard length > 1e-9 else { return nil }
    let angle = angleFromPointer(start: start, end: end, snapStep: snapStep)
    let to: ColorSamplePoint
    if snapStep != nil {
        let rad = angle * .pi / 180.0
        to = ColorSamplePoint(x: start.x + sin(rad) * length, y: start.y - cos(rad) * length)
    } else {
        to = end
    }

    var samples: [RawGradientSample] = []
    for i in 0..<count {
        let t = Double(i) / Double(count - 1)
        let pt = ColorSamplePoint(x: start.x + (to.x - start.x) * t, y: start.y + (to.y - start.y) * t)
        if let px = readPixel(pt) {
            samples.append(RawGradientSample(offset: t, rgba: px))
        }
    }

    guard let fitted = fitGradientStops(samples, tolerance: tolerance, minStops: minStops, maxStops: maxStops, smoothing: smoothing) else {
        return nil
    }
    return SampledLineGradient(stops: fitted.stops, angle: angle, maxError: fitted.maxError, endPoint: to)
}
