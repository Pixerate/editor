import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Smooth expanding-foam / marshmallow puff paint (`puff.style = "marshmallow"`,
/// `puffSmax`, `puffMarshmallowAt`, `marshmallow-puff`, `expanding-foam`):
/// bit-exact FNV-1a parity with TS core, live metaball sphere clustering,
/// heat activation, relighting, and JSON round-trip.
final class PaintMarshmallowPuffTests: XCTestCase {
    private func fnv1a(_ bytes: [UInt8]) -> (hash: UInt32, sum: Int) {
        var h: UInt32 = 0x811c9dc5
        var sum = 0
        for b in bytes {
            h ^= UInt32(b)
            h = h &* 0x01000193
            sum += Int(b)
        }
        return (h, sum)
    }

    func testPuffSmaxAndPuffMarshmallowAtDeterminism() {
        XCTAssertEqual(puffSmax(10, 20, 0), 20)
        XCTAssertEqual(puffSmax(15, 15, 10), 17.5, accuracy: 1e-6)
        let a = puffMarshmallowAt(20, 30)
        let b = puffMarshmallowAt(20, 30)
        XCTAssertEqual(a.dome, b.dome)
        XCTAssertEqual(a.crease, b.crease)

        var maxDome = 0.0
        var maxCrease = 0.0
        for y in 0..<32 {
            for x in 0..<32 {
                let m = puffMarshmallowAt(x, y)
                if m.dome > maxDome { maxDome = m.dome }
                if m.crease > maxCrease { maxCrease = m.crease }
                XCTAssertGreaterThanOrEqual(m.dome, 0)
            }
        }
        XCTAssertGreaterThan(maxDome, 0.8)
        XCTAssertGreaterThan(maxCrease, 0.15)
    }

    func testPresetsControlsAndThumbnails() throws {
        let c = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        let b = try XCTUnwrap(c.getBrush("marshmallow-puff"))
        XCTAssertEqual(b.puff?.style, "marshmallow")
        XCTAssertEqual(b.puff?.instant, true)
        let e = try XCTUnwrap(c.getBrush("expanding-foam"))
        XCTAssertEqual(e.puff?.style, "marshmallow")
        XCTAssertEqual(e.puff?.instant, false)

        let tMarsh = try renderBrushThumbnail(b, paper: c.doc.paper, width: 96, height: 48, color: "#fbcfe8")
        let tSponge = try renderBrushThumbnail(try XCTUnwrap(c.getBrush("sponge-puff")), paper: c.doc.paper, width: 96, height: 48, color: "#fbcfe8")
        XCTAssertNotEqual(fnv1a(tMarsh.data).hash, fnv1a(tSponge.data).hash)
    }

    func testMarshmallowBillowingAndExpandingFoamHeatRoundTrip() throws {
        let c = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: layerId, color: "#f472b6", brushId: "marshmallow-puff", brush: ["tip": ["size": 18]], seed: 19),
            points: [
                PenPoint(x: 16, y: 64, pressure: 0.25),
                PenPoint(x: 48, y: 58, pressure: 0.9),
                PenPoint(x: 84, y: 62, pressure: 1.0),
                PenPoint(x: 112, y: 70, pressure: 0.2),
            ]
        )
        let thick = try XCTUnwrap(c.doc.thick?.get(layerId))
        XCTAssertNil(thick.puff)
        XCTAssertGreaterThan(try XCTUnwrap(thick.height.bounds).height, 24)
        let centerHeight = readPixel(thick.height, 84, 62)[0]
        XCTAssertGreaterThan(centerHeight, 140)
        XCTAssertEqual(readPixel(thick.material, 84, 62)[0], 44)
        XCTAssertLessThan(readPixel(thick.height, 112, 70)[0], centerHeight)

        let c2 = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        let id2 = try XCTUnwrap(c2.doc.activeLayerId)
        _ = try c2.paintStroke(
            PaintStrokeInit(layerId: id2, color: "#fde68a", brushId: "expanding-foam", seed: 23),
            points: [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
        )
        let pre = try XCTUnwrap(c2.doc.thick?.get(id2))
        XCTAssertFalse(pre.puffStyle?.tiles.isEmpty ?? true)
        let flatH = readPixel(pre.height, 64, 64)[0]

        let saved = c2.toJSON()
        let reopened = try PaintEditorController(width: 128, height: 128)
        _ = try reopened.loadJSON(.object(saved))
        XCTAssertFalse(reopened.doc.thick?.get(id2)?.puffStyle?.tiles.isEmpty ?? true)
        XCTAssertEqual(fnv1a(reopened.compositePixels().data).hash, fnv1a(c2.compositePixels().data).hash)

        _ = try c2.paintHeat(points: [Point2(x: 24, y: 64), Point2(x: 64, y: 64), Point2(x: 104, y: 64)], radius: 60, temperature: 1)
        let post = try XCTUnwrap(c2.doc.thick?.get(id2))
        XCTAssertGreaterThan(readPixel(post.height, 64, 64)[0], flatH + 35)
        XCTAssertEqual(readPixel(post.material, 64, 64)[0], 44)
        XCTAssertNil(post.puffStyle)
    }

    func testCompositeParityWithTypeScriptCore() throws {
        let c1 = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        _ = try c1.paintStroke(
            PaintStrokeInit(color: "#fbcfe8", brushId: "marshmallow-puff", seed: 17),
            points: [
                PenPoint(x: 24, y: 74, pressure: 0.45),
                PenPoint(x: 56, y: 58, pressure: 1.0),
                PenPoint(x: 96, y: 72, pressure: 0.65),
            ]
        )
        let h1 = fnv1a(c1.compositePixels().data)
        XCTAssertEqual(h1.hash, 831382247)
        XCTAssertEqual(h1.sum, 16452948)

        let c2 = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        _ = try c2.paintStroke(
            PaintStrokeInit(color: "#fde68a", brushId: "expanding-foam", seed: 29),
            points: [PenPoint(x: 28, y: 64, pressure: 1), PenPoint(x: 100, y: 64, pressure: 1)]
        )
        _ = try c2.paintHeat(points: [Point2(x: 28, y: 64), Point2(x: 64, y: 64), Point2(x: 100, y: 64)], radius: 60, temperature: 1)
        let h2 = fnv1a(c2.compositePixels().data)
        XCTAssertEqual(h2.hash, 1982473358)
        XCTAssertEqual(h2.sum, 16357891)
    }

    /// Porous puff paint clears the marshmallow mask, and erasing all the unheated foam drops
    /// the mask (`paint-marshmallow-puff.test.ts`).
    func testPorousPuffClearsMaskAndEraserDropsOrphanedMask() throws {
        func styleAt(_ c: PaintEditorController, _ id: String, _ x: Int, _ y: Int) -> Int {
            guard let ps = c.doc.thick?.get(id)?.puffStyle else { return 0 }
            return readPixel(ps, x, y)[0]
        }
        let row = [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
        let c = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        let id = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.paintStroke(PaintStrokeInit(layerId: id, brushId: "expanding-foam"), points: row)
        XCTAssertEqual(styleAt(c, id, 64, 64), 255)
        _ = try c.paintStroke(PaintStrokeInit(layerId: id, brushId: "puff-paint"), points: row)
        XCTAssertEqual(styleAt(c, id, 64, 64), 0)

        let e = try PaintEditorController(width: 128, height: 128, paperPreset: "smooth")
        let eid = try XCTUnwrap(e.doc.activeLayerId)
        _ = try e.paintStroke(PaintStrokeInit(layerId: eid, brushId: "expanding-foam"), points: row)
        XCTAssertGreaterThan(e.doc.thick?.get(eid)?.puffStyle?.tiles.count ?? 0, 0)
        _ = try e.paintStroke(
            PaintStrokeInit(layerId: eid, brushId: "eraser-hard", brush: ["tip": ["size": 120]]),
            points: [PenPoint(x: 0, y: 64, pressure: 1), PenPoint(x: 128, y: 64, pressure: 1)]
        )
        XCTAssertEqual(e.doc.thick?.get(eid)?.puff?.tiles.count ?? 0, 0)
        XCTAssertNil(e.doc.thick?.get(eid)?.puffStyle)
    }
}
