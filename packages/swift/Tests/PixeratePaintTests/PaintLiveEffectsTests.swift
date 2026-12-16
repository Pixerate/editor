import XCTest
import PixerateCore
@testable import PixeratePaint

/// Effect paints painted live (begin, points pushed a few at a time, end, then the wet clock), as an app or
/// `PaintDirector` paints them. Mirrors the live tests in the core's `paint-vortex`, `paint-editor-shy`,
/// `paint-editor-weathering` and `paint-editor-surface-deposit` tests.
final class PaintLiveEffectsTests: XCTestCase {
    private func live(_ c: PaintEditorController, _ brushId: String, _ points: [PenPoint], color: String? = nil, seed: Int = 1, frame: () -> Void = {}) throws -> PaintStrokeResult {
        var i = PaintStrokeInit(seed: seed)
        i.brushId = brushId
        if let color { i.color = color }
        i.snapToPerspective = false
        i.start = Point2(x: points[0].x, y: points[0].y)
        let s = try c.beginStroke(i)
        var k = 0
        while k < points.count {
            s.push(Array(points[k..<min(points.count, k + 4)]))
            frame()
            k += 4
        }
        return try s.end()
    }

    private func loop(_ cx: Double, _ cy: Double, _ r: Double, _ steps: Int = 24) -> [PenPoint] {
        (0...steps).map { i in
            let t = Double(i) / Double(steps) * Double.pi * 2
            return PenPoint(x: cx + cos(t) * r, y: cy + sin(t) * r, pressure: 0.8)
        }
    }

    func testAWetVortexWindsTheWetPaintRoundTheShape() throws {
        func paint(_ vortex: Bool) throws -> (result: PaintStrokeResult?, pixels: [UInt8]) {
            let c = try PaintEditorController(width: 160, height: 120)
            var now = 0.0
            func frame() {
                now += 1000.0 / 30
                c.tickWet(now)
            }
            func band(_ y: Double) -> [PenPoint] { (0..<24).map { PenPoint(x: 20 + Double($0) * 5, y: y, pressure: 0.8) } }
            _ = try live(c, "watercolor-round", band(45), color: "#2563eb", frame: frame)
            _ = try live(c, "watercolor-round", band(60), color: "#dc2626", frame: frame)
            _ = try live(c, "watercolor-round", band(75), color: "#16a34a", frame: frame)
            let res = vortex ? try live(c, "wet-vortex", loop(80, 60, 28), frame: frame) : nil
            for _ in 0..<(vortex ? 0 : 7) { frame() }
            for _ in 0..<60 { frame() }
            return (res, c.compositePixels(wet: "display").data)
        }
        let still = try paint(false)
        let wound = try paint(true)
        XCTAssertEqual(wound.result?.wet, true)
        XCTAssertGreaterThan(wound.result?.vortex?.maxDisplacement ?? 0, 10)
        var changed = 0
        for i in stride(from: 0, to: still.pixels.count, by: 4) {
            let d = abs(Int(still.pixels[i]) - Int(wound.pixels[i])) + abs(Int(still.pixels[i + 1]) - Int(wound.pixels[i + 1])) + abs(Int(still.pixels[i + 2]) - Int(wound.pixels[i + 2]))
            if d > 24 { changed += 1 }
        }
        // A visible vortex: thousands of pixels differ from the same wash left alone.
        XCTAssertGreaterThan(changed, 1500)
    }

    func testALiveStrokeReportsTheShyPaintItMoved() throws {
        let c = try PaintEditorController(width: 96, height: 64)
        let shy = try live(c, "wallflower", [PenPoint(x: 40, y: 16, pressure: 1), PenPoint(x: 40, y: 48, pressure: 1)], color: "#be185d")
        XCTAssertNil(shy.shyMoves)
        let near = try live(c, "marker", [PenPoint(x: 60, y: 16, pressure: 1), PenPoint(x: 60, y: 48, pressure: 1)], color: "#0f172a", seed: 2)
        let moves = try XCTUnwrap(near.shyMoves)
        XCTAssertEqual(moves.count, 1)
        XCTAssertEqual(moves[0].kind, "retreat")
        XCTAssertEqual(moves[0].from, near.strokeId)
        XCTAssertLessThan(moves[0].moved.x, 0)
        XCTAssertNotNil(moves[0].area)
    }

    func testShyPaintBendsOnlyTheEndAStrokeComesNear() throws {
        let c = try PaintEditorController(width: 320, height: 128)
        _ = try live(c, "skittish", [PenPoint(x: 16, y: 64, pressure: 1), PenPoint(x: 304, y: 64, pressure: 1)], color: "#0369a1", seed: 4)
        let before = c.compositePixels()
        let near = try live(c, "marker", [PenPoint(x: 4, y: 90, pressure: 1), PenPoint(x: 36, y: 90, pressure: 1)], color: "#0f172a", seed: 5)
        let move = try XCTUnwrap(near.shyMoves?.first)
        XCTAssertEqual(move.kind, "retreat")
        XCTAssertLessThan(move.moved.y, 0)
        let area = try XCTUnwrap(move.area)
        XCTAssertLessThan(area.x + area.width, 200)
        // The far end stays exactly where it was laid.
        let after = c.compositePixels()
        for y in 0 ..< 128 {
            for x in 200 ..< 320 {
                let k = (y * 320 + x) * 4
                XCTAssertEqual(Array(after.data[k ..< k + 4]), Array(before.data[k ..< k + 4]), "pixel \(x), \(y)")
            }
        }
        XCTAssertNotNil(c.shyState?.entries.first?.bend)
        _ = c.undo()
        XCTAssertNil(c.shyState?.entries.first?.bend)
    }

    func testALiveWeatheringStrokeShowsOnlyThePaintItKeeps() throws {
        let c = try PaintEditorController(width: 96, height: 64)
        let pts = [10.0, 30, 50, 70, 86].map { PenPoint(x: $0, y: 33, pressure: 1) }
        func begin(_ seed: Int) throws -> PaintLiveStroke {
            var i = PaintStrokeInit(seed: seed)
            i.brushId = "grime-wash"
            i.snapToPerspective = false
            i.start = Point2(x: pts[0].x, y: pts[0].y)
            let s = try c.beginStroke(i)
            s.push(pts)
            return s
        }
        let blank = c.compositePixels().data
        // On a flat sheet a recess wash keeps nothing: the live stroke shows nothing either.
        var s = try begin(1)
        XCTAssertEqual(c.compositePixels().data, blank)
        XCTAssertEqual(try s.end().weathering?.kept, 0)
        // Over thick paint, what the live stroke shows is what the stroke keeps.
        for (y, seed) in [(24.0, 2), (42.0, 3)] {
            var i = PaintStrokeInit(seed: seed)
            i.brushId = "paint-tube"
            i.color = "#94a3b8"
            _ = try c.paintStroke(i, points: [PenPoint(x: 10, y: y, pressure: 1), PenPoint(x: 86, y: y, pressure: 1)])
        }
        let before = c.compositePixels().data
        s = try begin(4)
        let shown = c.compositePixels().data
        XCTAssertNotEqual(shown, before)
        let kept = try XCTUnwrap(try s.end().weathering?.kept)
        XCTAssertGreaterThan(kept, 0)
        XCTAssertLessThan(kept, 1)
        XCTAssertEqual(c.compositePixels().data, shown)
    }

    func testALiveStrokeShowsHowTheGroundTakesIt() throws {
        // How much ink a live stroke shows: how much it darkens the sheet, before pen-up.
        func liveInk(_ surface: String, _ overrides: JSONObject) throws -> Int {
            let c = try PaintEditorController(width: 96, height: 64)
            _ = try c.setSurface(id: surface, overrides: overrides)
            let blank = c.compositePixels().data
            var i = PaintStrokeInit(seed: 3)
            i.brushId = "ink-pen"
            i.color = "#000000"
            i.snapToPerspective = false
            i.start = Point2(x: 8, y: 20)
            let s = try c.beginStroke(i)
            s.push([(30.0, 20.0), (60, 20), (88, 20), (88, 40), (8, 40)].map { PenPoint(x: $0.0, y: $0.1, pressure: 1) })
            let px = c.compositePixels().data
            var ink = 0
            for k in stride(from: 0, to: px.count, by: 4) { ink += Int(blank[k]) - Int(px[k]) }
            _ = try s.end()
            return ink
        }
        let plain = try liveInk("smooth", JSONObject())
        XCTAssertGreaterThan(plain, 0)
        let patchy = try liveInk("patchy-gesso", ["deposit": .object(["scale": .number(12), "low": .number(0)])])
        XCTAssertLessThan(Double(patchy), Double(plain) * 0.85)
    }
}
