import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Oil-slick thin-film iridescence contours and post-stroke settling parity with TypeScript.
final class PaintOilSlickTests: XCTestCase {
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

    private func viewportHash(_ c: PaintEditorController, _ w: Int = 96, _ h: Int = 96) -> SurfaceHash {
        var tile0: [UInt8]?
        c.compositeTiles { tx, ty, data, _ in
            if tx == 0 && ty == 0 { tile0 = data }
        }
        let data = tile0 ?? []
        var hash: UInt32 = 0x811c9dc5
        var sum = 0
        for y in 0..<h {
            for x in 0..<w {
                let i = (y * TILE + x) * 4
                for k in 0..<4 {
                    let v = Int(data[i + k])
                    hash = (hash ^ UInt32(v)) &* 0x01000193
                    sum += v
                }
            }
        }
        return SurfaceHash(hash: hash, sum: sum)
    }

    func testOilContourNmAndSettleFluxMath() {
        XCTAssertEqual(oilContourNm(32, 48, 520, 0, 0.7), 520)
        XCTAssertEqual(oilContourNm(32, 48, 50, 0, 0.7), 100)
        XCTAssertEqual(oilContourNm(32, 48, 1200, 0, 0.7), 1000)

        let cCenter = oilContourNm(32, 48, 520, 0.85, 0.9)
        let cEdge = oilContourNm(32, 48, 520, 0.85, 0.1)
        let cOther = oilContourNm(72, 48, 520, 0.85, 0.9)
        XCTAssertGreaterThanOrEqual(cCenter, 100)
        XCTAssertLessThanOrEqual(cCenter, 1000)
        XCTAssertNotEqual(cCenter, cEdge)
        XCTAssertNotEqual(cCenter, cOther)

        XCTAssertEqual(oilSettleFlux(0, 2200), 1)
        XCTAssertEqual(oilSettleFlux(-10, 2200), 1)
        XCTAssertEqual(oilSettleFlux(2200, 2200), 0)
        XCTAssertEqual(oilSettleFlux(3000, 2200), 0)
        XCTAssertEqual(oilSettleFlux(100, 0), 0)
        let f400 = oilSettleFlux(400, 2200)
        let f1200 = oilSettleFlux(1200, 2200)
        XCTAssertLessThan(f400, 1)
        XCTAssertGreaterThan(f400, f1200)
        XCTAssertGreaterThan(f1200, 0)

        XCTAssertEqual(foldFilmNm(520), 520, accuracy: 1e-8)
        XCTAssertEqual(foldFilmNm(1100), 900, accuracy: 1e-8)
    }

    func testOilSlickMatchesTypeScriptHashesAndSettlesBitExact() throws {
        let strokePts = [
            PenPoint(x: 16, y: 48, pressure: 1),
            PenPoint(x: 80, y: 48, pressure: 1),
        ]
        let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
        _ = try c.paintStroke(PaintStrokeInit(brushId: "oil-slick", seed: 11), points: strokePts)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        let committedFilm = try XCTUnwrap(c.doc.thick?.get(layerId)?.film)

        XCTAssertEqual(surfaceHash(committedFilm), SurfaceHash(hash: 1253526140, sum: 2021443))
        XCTAssertTrue(c.hasActiveFilmSettleAnimations())

        XCTAssertTrue(c.stepFilmSettleAnimations(1000))
        let f0 = try XCTUnwrap(c.filmSettleAnimationSurface(layerId))
        XCTAssertEqual(surfaceHash(f0), SurfaceHash(hash: 4193495743, sum: 2088376))
        XCTAssertEqual(viewportHash(c), SurfaceHash(hash: 2218056586, sum: 7889775))

        XCTAssertTrue(c.stepFilmSettleAnimations(1400))
        let f400 = try XCTUnwrap(c.filmSettleAnimationSurface(layerId))
        XCTAssertEqual(surfaceHash(f400), SurfaceHash(hash: 60022349, sum: 2072062))
        XCTAssertEqual(viewportHash(c), SurfaceHash(hash: 672950033, sum: 7900564))

        XCTAssertTrue(c.stepFilmSettleAnimations(2200))
        let f1200 = try XCTUnwrap(c.filmSettleAnimationSurface(layerId))
        XCTAssertEqual(surfaceHash(f1200), SurfaceHash(hash: 110860652, sum: 2029271))
        XCTAssertEqual(viewportHash(c), SurfaceHash(hash: 1366186755, sum: 7904892))

        XCTAssertTrue(c.stepFilmSettleAnimations(3500))
        XCTAssertFalse(c.hasActiveFilmSettleAnimations())
        XCTAssertNil(c.filmSettleAnimationSurface(layerId))
        XCTAssertEqual(viewportHash(c), SurfaceHash(hash: 2867760719, sum: 7908304))
        let settledFilm = try XCTUnwrap(c.doc.thick?.get(layerId)?.film)
        XCTAssertEqual(surfaceHash(settledFilm), SurfaceHash(hash: 1253526140, sum: 2021443))
    }

    func testUndoCancelsActiveFilmSettleAnimation() throws {
        let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "oil-slick", seed: 11),
            points: [PenPoint(x: 16, y: 48, pressure: 1), PenPoint(x: 80, y: 48, pressure: 1)]
        )
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        XCTAssertTrue(c.hasActiveFilmSettleAnimations())
        XCTAssertTrue(c.stepFilmSettleAnimations(1000))
        XCTAssertNotNil(c.filmSettleAnimationSurface(layerId))

        _ = c.undo()
        XCTAssertFalse(c.hasActiveFilmSettleAnimations())
        XCTAssertNil(c.filmSettleAnimationSurface(layerId))
    }
}
