import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Textured puff paint (`puffLobeAt`, `bakeInstantPuff`, porous foam cavity AO, `cloud-puff`/`sponge-puff`) parity with TS.
final class PaintPuffTexturesTests: XCTestCase {
    private struct SurfaceHash: Equatable {
        let hash: UInt32
        let sum: Int
    }

    private func surfaceHash(_ surface: TiledSurface, _ w: Int = 96, _ h: Int = 96) -> SurfaceHash {
        var hash: UInt32 = 0x811c9dc5
        var sum = 0
        for y in 0..<h {
            for x in 0..<w {
                for c in readPixel(surface, x, y) {
                    hash = (hash ^ UInt32(c)) &* 0x01000193
                    sum += c
                }
            }
        }
        return SurfaceHash(hash: hash, sum: sum)
    }

    private func rgbaHash(_ data: [UInt8]) -> SurfaceHash {
        var hash: UInt32 = 0x811c9dc5
        var sum = 0
        for v in data {
            let iv = Int(v)
            hash = (hash ^ UInt32(iv)) &* 0x01000193
            sum += iv
        }
        return SurfaceHash(hash: hash, sum: sum)
    }

    func testPuffLobeAtDeterminismAndSpread() {
        XCTAssertEqual(puffLobeAt(12, 34), puffLobeAt(12, 34))
        let samples = (0..<400).map { i in puffLobeAt(i % 20, i / 20) }
        XCTAssertLessThan(samples.min()!, 0.25)
        XCTAssertGreaterThan(samples.max()!, 0.75)
    }

    func testCloudPuffAndSpongePuffMatchTypeScriptHashes() throws {
        let pts = [
            PenPoint(x: 16, y: 48, pressure: 1),
            PenPoint(x: 80, y: 48, pressure: 1),
        ]
        let expected: [(String, SurfaceHash, SurfaceHash)] = [
            ("cloud-puff", SurfaceHash(hash: 1843246715, sum: 382496), SurfaceHash(hash: 300260756, sum: 8189253)),
            ("sponge-puff", SurfaceHash(hash: 2688203613, sum: 528280), SurfaceHash(hash: 29244306, sum: 7825043)),
        ]
        for (brushId, expHeight, expComp) in expected {
            let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
            _ = try c.paintStroke(PaintStrokeInit(brushId: brushId, seed: 11), points: pts)
            let layerId = try XCTUnwrap(c.doc.activeLayerId)
            let th = try XCTUnwrap(c.doc.thick?.get(layerId))
            XCTAssertGreaterThan(readPixel(th.height, 48, 48)[0], 150, brushId)
            XCTAssertEqual(readPixel(th.material, 48, 48)[0], 10, brushId)
            XCTAssertTrue(th.puff?.tiles.isEmpty ?? true, brushId)
            XCTAssertEqual(surfaceHash(th.height), expHeight, "\(brushId) height parity")
            XCTAssertEqual(rgbaHash(c.compositePixels().data), expComp, "\(brushId) composite parity")
        }
    }

    func testAutoPuffPreservesEarlierHeatActivatedPuffAndUndoesInOneStep() throws {
        let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "puff-paint", seed: 4),
            points: [PenPoint(x: 16, y: 24, pressure: 1), PenPoint(x: 80, y: 24, pressure: 1)]
        )
        let id = try XCTUnwrap(c.doc.activeLayerId)
        let earlierCharge = readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.puff), 48, 24)
        XCTAssertGreaterThan(earlierCharge[0], 200)

        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "cloud-puff", seed: 5),
            points: [PenPoint(x: 16, y: 72, pressure: 1), PenPoint(x: 80, y: 72, pressure: 1)]
        )
        XCTAssertGreaterThan(readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.height), 48, 72)[0], 150)
        XCTAssertEqual(readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.puff), 48, 24), earlierCharge)

        let heated = try c.paintHeat(points: [Point2(x: 48, y: 24)], radius: 24)
        XCTAssertEqual(heated["puffed"]?.arrayValue?.count, 1)
        XCTAssertEqual(readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.puff), 48, 24)[0], 0)

        _ = c.undo()
        _ = c.undo()
        XCTAssertEqual(readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.height), 48, 72)[0], 0)
        XCTAssertEqual(readPixel(try XCTUnwrap(c.doc.thick?.get(id)?.puff), 48, 24), earlierCharge)
    }
}
