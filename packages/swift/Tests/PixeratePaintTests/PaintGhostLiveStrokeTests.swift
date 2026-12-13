import XCTest
@testable import PixeratePaint

/// Ghost paint painted live (begin, a glide to the start with the wet clock running, then points frame by frame, as
/// `PaintDirector` paints), in more than one colour on one layer. Mirrors `tests/paint-ghost.test.ts` in the core.
final class PaintGhostLiveStrokeTests: XCTestCase {
    func testASecondLiveGhostColourStaysAGhostWhileTheFirstIsStillFading() throws {
        let c = try PaintEditorController(width: 180, height: 120)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        var now = 0.0
        func frame() {
            now += 1000.0 / 30
            c.tickWet(now)
        }
        func paintLive(_ color: String, _ y: Double) throws {
            var i = PaintStrokeInit(seed: 3)
            i.brushId = "ghost-wash"
            i.color = color
            i.snapToPerspective = false
            i.start = Point2(x: 30, y: y)
            let live = try c.beginStroke(i)
            // The cursor glides to the start for half a second: no dabs yet.
            for _ in 0..<15 { frame() }
            for k in 0...12 {
                live.push([PenPoint(x: 30 + Double(k) * 10, y: y, pressure: 0.7)])
                frame()
            }
            _ = try live.end()
            for _ in 0..<6 { frame() }
        }

        try paintLive("#dc2626", 30)
        XCTAssertNotNil(c.wet.world?.getGhost(layerId))
        // The second colour starts while the first ghost is still fading.
        try paintLive("#2563eb", 60)
        XCTAssertNotNil(c.wet.world?.getGhost(layerId))
        XCTAssertEqual(c.wet.world?.isLit(layerId), false)
        // A third ghost stroke on the layer is still ghost paint, not refused as light.
        try paintLive("#16a34a", 90)
        XCTAssertEqual(c.wet.world?.isLit(layerId), false)

        _ = try c.dryPaint()
        XCTAssertEqual(c.wet.world?.isLit(layerId) ?? false, false)
        XCTAssertEqual(try c.lightOf()["hasLight"], .bool(false))
    }

    func testALiveGhostStrokeLongerThanItsLingerStaysAGhost() throws {
        let c = try PaintEditorController(width: 180, height: 120)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        var i = PaintStrokeInit(seed: 4)
        i.brushId = "ghost-wash"
        i.color = "#dc2626"
        i.brush = ["ghost": ["linger": 1, "smear": 0.3]]
        i.snapToPerspective = false
        i.start = Point2(x: 20, y: 60)
        // A slow hand: six seconds of points, a frame at a time, on a ghost that lingers one second.
        let live = try c.beginStroke(i)
        var now = 0.0
        for k in 0..<180 {
            live.push([PenPoint(x: 20 + Double(k) * 0.8, y: 60, pressure: 0.7)])
            now += 1000.0 / 30
            c.tickWet(now)
            XCTAssertEqual(c.wet.world?.isLit(layerId), false, "lit at frame \(k)")
            if c.wet.world?.isLit(layerId) == true { break }
        }
        _ = try live.end()
        XCTAssertNotNil(c.wet.world?.getGhost(layerId))
        XCTAssertEqual(try c.lightOf()["hasLight"], .bool(false))

        var next = PaintStrokeInit(seed: 5)
        next.brushId = "ghost-wash"
        next.color = "#2563eb"
        next.start = Point2(x: 20, y: 90)
        try c.beginStroke(next).cancel()
        _ = try c.dryPaint()
        XCTAssertEqual(try c.lightOf()["hasLight"], .bool(false))
    }
}
