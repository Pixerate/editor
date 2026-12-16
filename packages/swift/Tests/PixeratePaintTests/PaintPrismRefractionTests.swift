import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Optical refractive prism paint (`impasto.refraction` / `ThickChannels.refraction`):
/// bit-exact FNV-1a composite parity with TS core, chromatic dispersion over underlying
/// stripes both cross-layer and same-layer, view tilt reactivity, and JSON round-trip.
final class PaintPrismRefractionTests: XCTestCase {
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

    private func buildParityScene(_ preset: String, tilt: PaintViewTilt? = nil) throws -> PaintEditorController {
        let c = try PaintEditorController(width: 128, height: 128)
        let bg = try XCTUnwrap(c.doc.activeLayerId)
        let top = try c.addLayer(name: "Prism").id
        _ = try c.setColor("#ef4444")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bg, brushId: "ink-pen", brush: ["tip": ["size": 22]]),
            points: [PenPoint(x: 16, y: 40, pressure: 1), PenPoint(x: 112, y: 40, pressure: 1)]
        )
        _ = try c.setColor("#22c55e")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bg, brushId: "ink-pen", brush: ["tip": ["size": 22]]),
            points: [PenPoint(x: 16, y: 64, pressure: 1), PenPoint(x: 112, y: 64, pressure: 1)]
        )
        _ = try c.setColor("#2563eb")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bg, brushId: "ink-pen", brush: ["tip": ["size": 22]]),
            points: [PenPoint(x: 16, y: 88, pressure: 1), PenPoint(x: 112, y: 88, pressure: 1)]
        )
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: top, brushId: preset),
            points: [
                PenPoint(x: 24, y: 78, pressure: 0.9),
                PenPoint(x: 64, y: 58, pressure: 1.0),
                PenPoint(x: 104, y: 76, pressure: 0.85),
            ]
        )
        if let tilt { _ = try c.setViewTilt(x: tilt.x, y: tilt.y) }
        return c
    }

    func testCompositeParityWithTypeScriptCore() throws {
        let c1 = try buildParityScene("prism-paint")
        let h1 = fnv1a(c1.compositePixels().data)
        XCTAssertEqual(h1.hash, 2675039353)
        XCTAssertEqual(h1.sum, 13169746)

        let c2 = try buildParityScene("crystal-lens", tilt: PaintViewTilt(x: 0.35, y: -0.25))
        let h2 = fnv1a(c2.compositePixels().data)
        XCTAssertEqual(h2.hash, 3768041092)
        XCTAssertEqual(h2.sum, 13242425)
    }

    func testPresetsControlsAndThumbnails() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        for id in ["prism-paint", "crystal-lens"] {
            let b = try XCTUnwrap(c.getBrush(id), id)
            XCTAssertEqual(b.engine, "impasto")
            XCTAssertGreaterThan(b.impasto.refraction, 0.9)
            let controls = brushEngineControls(b)
            XCTAssertTrue(controls?.sliders.contains { $0.path == "impasto.refraction" } ?? false, id)
        }
        XCTAssertEqual(c.getBrush("prism-paint")?.impasto.tool, "prism")
        XCTAssertEqual(c.getBrush("crystal-lens")?.impasto.tool, "gloop")

        let tPrism = try renderBrushThumbnail(try XCTUnwrap(c.getBrush("prism-paint")), paper: c.doc.paper, width: 96, height: 48, color: "#eef6ff")
        let tPlain = try renderBrushThumbnail(try XCTUnwrap(c.getBrush("gloop-pen")), paper: c.doc.paper, width: 96, height: 48, color: "#f2f8ff")
        XCTAssertNotEqual(fnv1a(tPrism.data).hash, fnv1a(tPlain.data).hash)
    }

    func testSameLayerAndCrossLayerRefractionAndRoundTrip() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let bgId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.setColor("#ef4444")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bgId, brushId: "ink-pen", brush: ["tip": ["size": 18]]),
            points: [PenPoint(x: 16, y: 46, pressure: 1), PenPoint(x: 112, y: 46, pressure: 1)]
        )
        _ = try c.setColor("#2563eb")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bgId, brushId: "ink-pen", brush: ["tip": ["size": 18]]),
            points: [PenPoint(x: 16, y: 80, pressure: 1), PenPoint(x: 112, y: 80, pressure: 1)]
        )
        let stripesOnly = fnv1a(c.compositePixels().data)

        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bgId, brushId: "prism-paint"),
            points: [PenPoint(x: 64, y: 24, pressure: 1), PenPoint(x: 64, y: 104, pressure: 1)]
        )
        let sameLayerComp = c.compositePixels()
        XCTAssertNotEqual(fnv1a(sameLayerComp.data).hash, stripesOnly.hash)

        var vividRed = 0
        var vividBlue = 0
        for y in 38...54 {
            for x in 56...72 {
                let i = (y * sameLayerComp.width + x) * 4
                if Int(sameLayerComp.data[i]) - Int(sameLayerComp.data[i + 2]) > 50 { vividRed += 1 }
            }
        }
        for y in 72...88 {
            for x in 56...72 {
                let i = (y * sameLayerComp.width + x) * 4
                if Int(sameLayerComp.data[i + 2]) - Int(sameLayerComp.data[i]) > 50 { vividBlue += 1 }
            }
        }
        XCTAssertGreaterThan(vividRed, 20)
        XCTAssertGreaterThan(vividBlue, 20)

        let lensLayer = try c.addLayer(name: "Crystal").id
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: lensLayer, brushId: "crystal-lens", brush: ["tip": ["size": 32]]),
            points: [PenPoint(x: 36, y: 64, pressure: 1), PenPoint(x: 92, y: 64, pressure: 1)]
        )
        let beforeTilt = fnv1a(c.compositePixels().data)
        _ = try c.setViewTilt(x: 0.55, y: -0.35)
        let afterTilt = fnv1a(c.compositePixels().data)
        XCTAssertNotEqual(afterTilt.hash, beforeTilt.hash)

        XCTAssertGreaterThan(c.doc.thick?[lensLayer]?.refraction?.tiles.count ?? 0, 0)
        let saved = c.toJSON()
        let reopened = try PaintEditorController(width: 128, height: 128)
        _ = try reopened.loadJSON(.object(saved))
        _ = try reopened.setViewTilt(x: 0.55, y: -0.35)
        XCTAssertEqual(fnv1a(reopened.compositePixels().data).hash, fnv1a(c.compositePixels().data).hash)
        XCTAssertEqual(fnv1a(reopened.compositePixels().data).sum, fnv1a(c.compositePixels().data).sum)
    }
}
