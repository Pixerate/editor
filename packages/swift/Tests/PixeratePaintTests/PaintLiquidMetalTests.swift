import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Reflective liquid metal paint (`impasto.reflection` / `ThickChannels.reflection`):
/// bit-exact FNV-1a composite parity with TS core, surroundings pickup across layers,
/// studio light / view tilt reactivity, and JSON round-trip.
final class PaintLiquidMetalTests: XCTestCase {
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

    private func layerSurface(_ c: PaintEditorController, _ id: String) -> TiledSurface {
        findLayer(c.doc.layers, id)!.layer.pixelSurface
    }

    private func buildParityScene(_ preset: String, tilt: PaintViewTilt? = nil) throws -> PaintEditorController {
        let c = try PaintEditorController(width: 128, height: 128)
        let bg = try XCTUnwrap(c.doc.activeLayerId)
        let top = try c.addLayer(name: "Metal").id
        _ = try c.setColor("#f97316")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bg, brushId: "ink-pen", brush: ["tip": ["size": 56]]),
            points: [PenPoint(x: 20, y: 34, pressure: 1), PenPoint(x: 108, y: 34, pressure: 1)]
        )
        _ = try c.setColor("#1d4ed8")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bg, brushId: "ink-pen", brush: ["tip": ["size": 56]]),
            points: [PenPoint(x: 20, y: 94, pressure: 1), PenPoint(x: 108, y: 94, pressure: 1)]
        )
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: top, brushId: preset),
            points: [
                PenPoint(x: 28, y: 64, pressure: 0.9),
                PenPoint(x: 64, y: 56, pressure: 1.0),
                PenPoint(x: 100, y: 72, pressure: 0.85),
            ]
        )
        if let tilt { _ = try c.setViewTilt(x: tilt.x, y: tilt.y) }
        return c
    }

    func testCompositeParityWithTypeScriptCore() throws {
        let c1 = try buildParityScene("liquid-metal")
        let h1 = fnv1a(c1.compositePixels().data)
        XCTAssertEqual(h1.hash, 1563642209)
        XCTAssertEqual(h1.sum, 10471338)

        let c2 = try buildParityScene("liquid-gold", tilt: PaintViewTilt(x: 0.35, y: -0.25))
        let h2 = fnv1a(c2.compositePixels().data)
        XCTAssertEqual(h2.hash, 817523965)
        XCTAssertEqual(h2.sum, 10591578)
    }

    func testSurroundingsReflectionAndLiveCrossLayerUpdates() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let bgId = try XCTUnwrap(c.doc.activeLayerId)
        let chromeId = try c.addLayer(name: "Chrome").id
        let accentId = try c.addLayer(name: "Accent").id

        _ = try c.setColor("#f97316")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bgId, brushId: "ink-pen", brush: ["tip": ["size": 70]]),
            points: [PenPoint(x: 24, y: 24, pressure: 1), PenPoint(x: 100, y: 24, pressure: 1)]
        )
        _ = try c.setColor("#2563eb")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bgId, brushId: "ink-pen", brush: ["tip": ["size": 70]]),
            points: [PenPoint(x: 24, y: 104, pressure: 1), PenPoint(x: 100, y: 104, pressure: 1)]
        )
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: chromeId, brushId: "liquid-chrome", brush: ["tip": ["size": 28], "impasto": ["reflection": 1]]),
            points: [PenPoint(x: 64, y: 28, pressure: 1), PenPoint(x: 64, y: 100, pressure: 1)]
        )

        let comp1 = c.compositePixels()
        var orangeBias = 0
        var blueBias = 0
        for y in 26...38 {
            for x in 54...74 {
                let i = (y * comp1.width + x) * 4
                orangeBias += Int(comp1.data[i]) - Int(comp1.data[i + 2])
            }
        }
        for y in 90...102 {
            for x in 54...74 {
                let i = (y * comp1.width + x) * 4
                blueBias += Int(comp1.data[i + 2]) - Int(comp1.data[i])
            }
        }
        XCTAssertGreaterThan(orangeBias, 200)
        XCTAssertGreaterThan(blueBias, 200)

        let chromeBefore = fnv1a(readRegion(layerSurface(c, chromeId), RasterRect(x: 0, y: 0, width: 128, height: 128)))
        _ = try c.setColor("#22c55e")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: accentId, brushId: "ink-pen", brush: ["tip": ["size": 60]]),
            points: [PenPoint(x: 96, y: 80, pressure: 1), PenPoint(x: 112, y: 104, pressure: 1)]
        )
        XCTAssertEqual(fnv1a(readRegion(layerSurface(c, chromeId), RasterRect(x: 0, y: 0, width: 128, height: 128))).hash, chromeBefore.hash)

        let comp2 = c.compositePixels()
        var gSum1 = 0
        var gSum2 = 0
        for y in 60...84 {
            for x in 60...70 {
                let i = (y * comp1.width + x) * 4
                gSum1 += Int(comp1.data[i + 1])
                gSum2 += Int(comp2.data[i + 1])
            }
        }
        XCTAssertGreaterThan(gSum2, gSum1)
    }

    func testViewTiltLightingJsonRoundTripAndFlattenUndo() throws {
        let c = try buildParityScene("liquid-metal")
        let base = fnv1a(c.compositePixels().data)
        _ = try c.setViewTilt(x: 0.6, y: -0.5)
        let tilted = fnv1a(c.compositePixels().data)
        XCTAssertNotEqual(tilted.hash, base.hash)

        _ = try c.setLighting(azimuth: 120, elevation: 25, relief: 0.9)
        let relit = fnv1a(c.compositePixels().data)
        XCTAssertNotEqual(relit.hash, tilted.hash)

        let metalId = try XCTUnwrap(c.doc.layers.last?.id)
        XCTAssertFalse(c.doc.thick?.get(metalId)?.reflection?.tiles.isEmpty ?? true)

        let saved = c.toJSON()
        let reopened = try PaintEditorController(width: 128, height: 128)
        _ = try reopened.loadJSON(.object(saved))
        _ = try reopened.setViewTilt(x: 0.6, y: -0.5)
        XCTAssertEqual(fnv1a(reopened.compositePixels().data).hash, relit.hash)

        let flat = try c.flattenRelief(metalId)
        XCTAssertEqual(flat["flattened"]?.boolValue, true)
        XCTAssertNil(c.doc.thick?.get(metalId))
        _ = c.undo()
        XCTAssertFalse(c.doc.thick?.get(metalId)?.reflection?.tiles.isEmpty ?? true)
        _ = c.redo()
        XCTAssertNil(c.doc.thick?.get(metalId))
    }

    /// A vortex winds the one-channel reflection surface with the paint, to the same bytes as the TypeScript core.
    func testVortexWindsReflectionWithThePaint() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let id = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "liquid-metal", brush: ["tip": ["size": 30]]),
            points: [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
        )
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "vortex", brush: ["tip": ["size": 20], "marks": ["kind": "vortex", "reach": 4, "turns": 0.5, "duration": 0]]),
            points: [PenPoint(x: 64, y: 78, pressure: 1)]
        )
        let reflection = try XCTUnwrap(c.doc.thick?.get(id)?.reflection)
        let wound = fnv1a(readRegion(reflection, RasterRect(x: 0, y: 0, width: 128, height: 128)))
        XCTAssertEqual(wound.hash, 3153614263)
        XCTAssertEqual(wound.sum, 678814)
    }
}
