import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Post-stroke gradient colour cycling (`motion.cycleDuration` / `motion.cycleTurns`) parity with TypeScript.
final class PaintGradientCycleTests: XCTestCase {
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

    private let rainbowDistance = PaintGradientSource(
        stops: [
            PaintGradientStop(offset: 0, color: "#ff2244"),
            PaintGradientStop(offset: 0.33, color: "#ffee22"),
            PaintGradientStop(offset: 0.66, color: "#22ddff"),
            PaintGradientStop(offset: 1, color: "#ff2244"),
        ],
        space: "oklab",
        map: PaintGradientMapping(by: "distance", length: 200, repeat: "repeat")
    )

    func testGradientCyclePhaseCubicEaseOutAndBounds() {
        XCTAssertEqual(gradientCyclePhase(0, 1600, 4), -4)
        XCTAssertEqual(gradientCyclePhase(-50, 1600, 4), -4)
        XCTAssertEqual(gradientCyclePhase(1600, 1600, 4), 0)
        XCTAssertEqual(gradientCyclePhase(2500, 1600, 4), 0)
        XCTAssertEqual(gradientCyclePhase(100, 0, 4), 0)
        XCTAssertEqual(gradientCyclePhase(100, 1600, 0), 0)

        let p0 = gradientCyclePhase(0, 1600, 4)
        let p200 = gradientCyclePhase(200, 1600, 4)
        let p800 = gradientCyclePhase(800, 1600, 4)
        let p1000 = gradientCyclePhase(1000, 1600, 4)
        XCTAssertLessThan(p0, p200)
        XCTAssertLessThan(p200, p800)
        XCTAssertLessThan(p800, p1000)
        XCTAssertLessThan(p1000, 0)
        XCTAssertGreaterThan(p200 - p0, p1000 - p800)
    }

    func testPaintGradientSamplerShiftsWithPhaseOffset() {
        let baseDab = PaintDabParams(travel: 25, index: 2, pressure: 0.4, lean: 0, speed: 0.5, direction: 0, time: 0)

        let s0 = PaintGradientSampler(rainbowDistance, seed: 1, phaseOffset: 0)
        let sShift = PaintGradientSampler(rainbowDistance, seed: 1, phaseOffset: -0.35)
        let sInt = PaintGradientSampler(rainbowDistance, seed: 1, phaseOffset: -3)
        XCTAssertNotEqual(sShift.dab(baseDab).rgb, s0.dab(baseDab).rgb)
        XCTAssertEqual(sInt.dab(baseDab).rgb[0], s0.dab(baseDab).rgb[0], accuracy: 1e-6)

        let mirrorSrc = PaintGradientSource(stops: rainbowDistance.stops, space: "oklab", map: PaintGradientMapping(by: "distance", length: 200, repeat: "mirror"))
        XCTAssertNotEqual(
            PaintGradientSampler(mirrorSrc, seed: 1, phaseOffset: -0.4).dab(baseDab).rgb,
            PaintGradientSampler(mirrorSrc, seed: 1, phaseOffset: 0).dab(baseDab).rgb
        )

        let clampSrc = PaintGradientSource(stops: rainbowDistance.stops, space: "oklab", map: PaintGradientMapping(by: "distance", length: 200, repeat: "clamp"))
        XCTAssertNotEqual(
            PaintGradientSampler(clampSrc, seed: 1, phaseOffset: -0.4).dab(baseDab).rgb,
            PaintGradientSampler(clampSrc, seed: 1, phaseOffset: 0).dab(baseDab).rgb
        )

        let pressSrc = PaintGradientSource(stops: rainbowDistance.stops, space: "oklab", map: PaintGradientMapping(by: "pressure"))
        XCTAssertNotEqual(
            PaintGradientSampler(pressSrc, seed: 1, phaseOffset: -0.3).dab(baseDab).rgb,
            PaintGradientSampler(pressSrc, seed: 1, phaseOffset: 0).dab(baseDab).rgb
        )

        let acrossSrc = PaintGradientSource(stops: rainbowDistance.stops, space: "oklab", map: PaintGradientMapping(by: "across-tip"))
        XCTAssertNotEqual(
            PaintGradientSampler(acrossSrc, seed: 1, phaseOffset: -0.25).tipTable(8).map(\.rgb),
            PaintGradientSampler(acrossSrc, seed: 1, phaseOffset: 0).tipTable(8).map(\.rgb)
        )
    }

    func testPrismSweepAndThickGradientCycleMatchTypeScriptHashesAndSettle() throws {
        let strokePts = [
            PenPoint(x: 16, y: 48, pressure: 1),
            PenPoint(x: 80, y: 48, pressure: 1),
        ]
        let impastoCyclePatch: JSONObject = [
            "tip": .object(["shape": .string("flat"), "size": .number(32), "hardness": .number(0.85), "spacing": .number(0.05), "angle": .number(90), "roundness": .number(0.55)]),
            "dynamics": .object(["smoothing": .number(0.25), "rotation": .string("stroke"), "minSize": .number(0.55)]),
            "motion": .object(["cycleDuration": .number(1.8), "cycleTurns": .number(4.5)]),
            "behaviour": .object([
                "surface": .string("thick"),
                "thick": .object(["applicator": .string("brush"), "thickness": .number(0.55), "gloss": .number(0.55), "load": .number(0.95), "drag": .number(0.2)]),
            ]),
            "colour": .object([
                "default": .object([
                    "type": .string("gradient"),
                    "stops": .array([
                        .object(["offset": .number(0), "color": .string("#ff006e")]),
                        .object(["offset": .number(0.2), "color": .string("#fb5607")]),
                        .object(["offset": .number(0.4), "color": .string("#ffbe0b")]),
                        .object(["offset": .number(0.6), "color": .string("#3a86ff")]),
                        .object(["offset": .number(0.8), "color": .string("#8338ec")]),
                        .object(["offset": .number(1), "color": .string("#ff006e")]),
                    ]),
                    "space": .string("oklab"),
                    "map": .object(["by": .string("distance"), "length": .number(280), "repeat": .string("repeat"), "unit": .string("px")]),
                ]),
                "own": .bool(true),
            ]),
        ]
        let prismSweepExpected: (h0: SurfaceHash, h200: SurfaceHash, h700: SurfaceHash, settled: SurfaceHash) = (
            h0: SurfaceHash(hash: 4818513, sum: 1490794),
            h200: SurfaceHash(hash: 3216148205, sum: 1606940),
            h700: SurfaceHash(hash: 325675077, sum: 1627696),
            settled: SurfaceHash(hash: 4818513, sum: 1490794)
        )

        for mode in ["prism-sweep", "impasto-cycle"] {
            let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
            if mode == "prism-sweep" {
                _ = try c.paintStroke(PaintStrokeInit(brushId: "prism-sweep", seed: 11), points: strokePts)
            } else {
                _ = try c.setBrushFacets(impastoCyclePatch, id: "impasto-brush", unset: ["exchange"])
                _ = try c.paintStroke(PaintStrokeInit(seed: 11), points: strokePts)
            }
            let layerId = try XCTUnwrap(c.doc.activeLayerId)
            let committed = try XCTUnwrap(findLayer(c.doc.layers, layerId)?.layer.pixelSurface)
            let committedHash = surfaceHash(committed)

            XCTAssertGreaterThan(committedHash.sum, 0, "\(mode) committed sum")
            XCTAssertTrue(c.hasActiveGradientCycleAnimations(), "\(mode) active right after stroke")

            XCTAssertTrue(c.stepGradientCycleAnimations(1000))
            let s0 = try XCTUnwrap(c.gradientCycleAnimationSurface(layerId), "\(mode) t=0")
            let h0 = surfaceHash(s0)

            XCTAssertTrue(c.stepGradientCycleAnimations(1200))
            let s200 = try XCTUnwrap(c.gradientCycleAnimationSurface(layerId), "\(mode) t=200")
            let h200 = surfaceHash(s200)

            XCTAssertTrue(c.stepGradientCycleAnimations(1700))
            let s700 = try XCTUnwrap(c.gradientCycleAnimationSurface(layerId), "\(mode) t=700")
            let h700 = surfaceHash(s700)

            XCTAssertEqual(Set([h0.hash, h200.hash, h700.hash]).count, 3, "\(mode) distinct frame hashes")
            if mode == "prism-sweep" {
                XCTAssertEqual(committedHash, prismSweepExpected.settled, "\(mode) committed surface parity")
                XCTAssertEqual(h0, prismSweepExpected.h0, "\(mode) t=0 parity")
                XCTAssertEqual(h200, prismSweepExpected.h200, "\(mode) t=200 parity")
                XCTAssertEqual(h700, prismSweepExpected.h700, "\(mode) t=700 parity")
            } else {
                XCTAssertNotEqual(h0.hash, committedHash.hash)
                XCTAssertNotEqual(h200.hash, committedHash.hash)
            }

            XCTAssertTrue(c.stepGradientCycleAnimations(3000))
            XCTAssertFalse(c.hasActiveGradientCycleAnimations(), "\(mode) settled")
            XCTAssertNil(c.gradientCycleAnimationSurface(layerId))
            let settledLayer = try XCTUnwrap(findLayer(c.doc.layers, layerId)?.layer.pixelSurface)
            XCTAssertEqual(surfaceHash(settledLayer), committedHash, "\(mode) final settled parity")
        }
    }

    func testUndoCancelsActiveGradientCycleAnimation() throws {
        let c = try PaintEditorController(width: 96, height: 96, paperPreset: "smooth")
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "prism-sweep", seed: 11),
            points: [PenPoint(x: 16, y: 48, pressure: 1), PenPoint(x: 80, y: 48, pressure: 1)]
        )
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        XCTAssertTrue(c.hasActiveGradientCycleAnimations())
        XCTAssertTrue(c.stepGradientCycleAnimations(1000))
        XCTAssertNotNil(c.gradientCycleAnimationSurface(layerId))

        _ = c.undo()
        XCTAssertFalse(c.hasActiveGradientCycleAnimations())
        XCTAssertNil(c.gradientCycleAnimationSurface(layerId))
    }
}
