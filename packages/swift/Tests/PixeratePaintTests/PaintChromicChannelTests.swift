import XCTest
import PixerateCore
@testable import PixeratePaint

/// Several thermochromic or photochromic strokes on one layer all react, not only the latest. Strokes 300 px
/// apart sit in different 256 px tiles, which a new stroke used to drop from the layer's channel. Mirrors the
/// "keeps every … stroke" tests in the core's `paint-uv-thermo` and `paint-chromic` tests.
final class PaintChromicChannelTests: XCTestCase {
    private let width = 800
    private let xs: [Double] = [40, 340, 640]

    private func line(_ x0: Double) -> [PenPoint] {
        (0..<5).map { PenPoint(x: x0 + Double($0) * 15, y: 60, pressure: 1) }
    }

    private func rgb(_ c: PaintEditorController, _ x: Int) -> [Int] {
        let px = c.compositePixels().data
        let i = (60 * width + x) * 4
        return [Int(px[i]), Int(px[i + 1]), Int(px[i + 2])]
    }

    func testEveryThermochromicStrokeTurnsWithHeatPaintedAtOnceOrLive() throws {
        let c = try PaintEditorController(width: Double(width), height: 120)
        for (k, x) in xs.prefix(2).enumerated() {
            _ = try c.paintStroke(PaintStrokeInit(brushId: "thermo-ink", seed: k + 1), points: line(x))
        }
        var i = PaintStrokeInit(brushId: "thermo-ink", seed: 3)
        i.snapToPerspective = false
        let pts = line(xs[2])
        i.start = Point2(x: pts[0].x, y: pts[0].y)
        let s = try c.beginStroke(i)
        s.push(Array(pts.dropFirst()))
        _ = try s.end()
        _ = try c.paintHeat(points: xs.map { Point2(x: $0 + 30, y: 60) }, radius: 60, temperature: 1)
        for x in xs {
            let px = rgb(c, Int(x) + 30)
            // Hot thermo-ink is orange (#ff7a18): red well over blue.
            XCTAssertGreaterThan(px[0], 200, "stroke at x=\(x)")
            XCTAssertGreaterThan(px[0], px[2], "stroke at x=\(x)")
        }
    }

    func testEveryPhotochromicStrokeTurnsInTheSun() throws {
        let c = try PaintEditorController(width: Double(width), height: 120)
        for (k, x) in xs.enumerated() {
            var i = PaintStrokeInit(brushId: "ink-pen", seed: k + 1)
            i.color = "#f1eee6"
            i.brush = ["tip": ["size": 24], "photochromic": ["uvColor": "#6d28d9", "threshold": 0.3]]
            _ = try c.paintStroke(i, points: line(x))
        }
        _ = try c.setUvLight(on: true, strength: 1, ambient: 1)
        for x in xs {
            let px = rgb(c, Int(x) + 30)
            let d = hypot(Double(px[0] - 0x6d), hypot(Double(px[1] - 0x28), Double(px[2] - 0xd9)))
            XCTAssertLessThan(d, 12, "stroke at x=\(x): \(px)")
        }
    }
}
