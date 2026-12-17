import XCTest
@testable import PixeratePaint
import PixerateCore
import PixerateRaster

final class PaintInteractiveLightingTests: XCTestCase {
    private func rgbFrom(_ img: (width: Int, height: Int, data: [UInt8]), _ x: Int, _ y: Int) -> (Double, Double, Double) {
        let i = (y * img.width + x) * 4
        return (Double(img.data[i]), Double(img.data[i + 1]), Double(img.data[i + 2]))
    }

    private func luma(_ rgb: (Double, Double, Double)) -> Double {
        rgb.0 * 0.2126 + rgb.1 * 0.7152 + rgb.2 * 0.0722
    }

    func testDefaultLightingOmitsOptionalFields() throws {
        let d = normalizeLighting(azimuth: nil, elevation: nil, relief: nil)
        XCTAssertEqual(d, DEFAULT_LIGHTING)
        XCTAssertNil(d.point)
        XCTAssertNil(d.emissiveCast)
        let c = try PaintEditorController(width: 96, height: 96)
        let saved = c.toJSON()
        XCTAssertNil(saved["lighting"])
    }

    func testPointLightMovesHighlightsAndShadowsAndClearRestores() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        _ = try c.setPaper(["color": "#1c1f26"])
        _ = try c.setLighting(azimuth: nil, elevation: nil, relief: 0.9)
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", seed: 7),
            points: [PenPoint(x: 64, y: 64, pressure: 1), PenPoint(x: 66, y: 64, pressure: 1)]
        )
        let baseline = c.compositePixels().data

        _ = try c.setPointLight(x: 24, y: 24, z: 65, color: "#fff2d8", intensity: 1.8, radius: 180)
        let tlImg = c.compositePixels()
        let tlNear = luma(rgbFrom(tlImg, 50, 50))
        let brOpp = luma(rgbFrom(tlImg, 84, 84))

        _ = try c.setPointLight(x: 104, y: 104, z: 65, color: "#d8eeff", intensity: 1.8, radius: 180)
        let brImg = c.compositePixels()
        let brNear = luma(rgbFrom(brImg, 84, 84))
        let tlOpp = luma(rgbFrom(brImg, 50, 50))

        XCTAssertGreaterThan(tlNear, tlOpp)
        XCTAssertGreaterThan(brNear, brOpp)

        _ = c.clearPointLight()
        XCTAssertNil(c.lighting.point)
        XCTAssertEqual(c.compositePixels().data, baseline)
    }

    func testEmissiveCastAndExtractLightEmittersAndRoundTrip() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        _ = try c.setPaper(["color": "#141820"])
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#9e8870", brushId: "heavy-trowel", seed: 5),
            points: [PenPoint(x: 44, y: 78, pressure: 0.95), PenPoint(x: 78, y: 48, pressure: 0.95)]
        )
        XCTAssertTrue(c.extractSceneLightEmitters().isEmpty)

        _ = try c.addLayer(name: "Neon")
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#ff8822", brushId: "glow-gel", seed: 12),
            points: [PenPoint(x: 20, y: 22, pressure: 0.95), PenPoint(x: 34, y: 22, pressure: 0.95)]
        )
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#22e5ff", brushId: "neon-marker", seed: 19),
            points: [PenPoint(x: 96, y: 104, pressure: 0.95), PenPoint(x: 108, y: 90, pressure: 0.95)]
        )

        let em = c.extractSceneLightEmitters()
        XCTAssertGreaterThanOrEqual(em.count, 2)
        XCTAssertLessThanOrEqual(em.count, MAX_LIGHT_EMITTERS)

        let before = c.compositePixels().data
        _ = try c.setLighting(azimuth: nil, elevation: nil, relief: 0.9, emissiveCast: 1.0)
        _ = try c.setPointLight(x: 30, y: 40, z: 72, color: "#aabbcc", intensity: 2.1, radius: 180)
        let after = c.compositePixels().data
        XCTAssertNotEqual(before, after)

        let saved = c.toJSON()
        let reloaded = try PaintEditorController(width: 16, height: 16)
        _ = try reloaded.loadJSON(.object(saved))
        XCTAssertEqual(reloaded.lighting.emissiveCast, 1.0)
        XCTAssertEqual(reloaded.lighting.point, PaintPointLight(x: 30, y: 40, z: 72, color: "#aabbcc", intensity: 2.1, radius: 180))
    }
}
