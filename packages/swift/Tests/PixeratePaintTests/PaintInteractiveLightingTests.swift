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

    func testSceneWideLocalLightingConsistencyAndFerrofluid() throws {
        let c = try PaintEditorController(width: 256, height: 256)
        _ = try c.setPaper(["color": "#e6e6e6"])
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#d8d8d8", brushId: "heavy-mound", seed: 1),
            points: [PenPoint(x: 210, y: 210, pressure: 1), PenPoint(x: 214, y: 210, pressure: 1)]
        )
        let flat = try c.addLayer(name: "FlatThin")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: flat.id, color: "#d8d8d8", brushId: "ink-pen", seed: 2),
            points: [PenPoint(x: 210, y: 128, pressure: 1), PenPoint(x: 216, y: 128, pressure: 1)]
        )
        let baseImg = c.compositePixels()
        let basePaper = luma(rgbFrom(baseImg, 220, 40))
        let baseFlat = luma(rgbFrom(baseImg, 212, 128))
        let baseThick = luma(rgbFrom(baseImg, 212, 210))

        _ = try c.setPointLight(x: 20, y: 20, z: 60, color: "#ffffff", intensity: 1.5, radius: 70)
        let litImg = c.compositePixels()
        let litPaper = luma(rgbFrom(litImg, 220, 40))
        let litFlat = luma(rgbFrom(litImg, 212, 128))
        let litThick = luma(rgbFrom(litImg, 212, 210))

        XCTAssertLessThan(litPaper, basePaper * 0.65)
        XCTAssertLessThan(litFlat, baseFlat * 0.65)
        XCTAssertLessThan(litThick, baseThick * 0.65)
        XCTAssertLessThan(abs(litFlat / baseFlat - litPaper / basePaper), 0.15)

        let ferro = try c.addLayer(name: "Ferro")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: ferro.id, color: "#888888", brushId: "ferrofluid", seed: 3),
            points: [PenPoint(x: 30, y: 30, pressure: 1), PenPoint(x: 40, y: 30, pressure: 1)]
        )
        let ferroBright = luma(rgbFrom(c.compositePixels(), 35, 30))
        _ = try c.setPointLight(x: 230, y: 230, z: 60, color: "#ffffff", intensity: 1.8, radius: 70)
        let ferroDim = luma(rgbFrom(c.compositePixels(), 35, 30))
        XCTAssertGreaterThan(ferroBright, ferroDim)
    }

    func testDirtyRectsExpandForLocalShadowsAndEmissiveStrokes() throws {
        let c = try PaintEditorController(width: 512, height: 512)
        _ = try c.setPointLight(x: 100, y: 100)
        let s1 = try c.beginStroke(PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", seed: 4))
        let v1 = c.version
        s1.push([PenPoint(x: 256, y: 256, pressure: 1), PenPoint(x: 258, y: 256, pressure: 1)])
        let ptDirty = c.dirtySince(v1)
        XCTAssertNotNil(ptDirty)
        if let box = ptDirty?.first {
            XCTAssertLessThanOrEqual(box.x, 256 - LOCAL_SHADOW_REACH)
            XCTAssertGreaterThanOrEqual(box.x + box.width, 258 + LOCAL_SHADOW_REACH)
        }
        s1.cancel()

        _ = c.clearPointLight()
        _ = try c.setLighting(azimuth: nil, elevation: nil, relief: nil, emissiveCast: 1.0)
        let s2 = try c.beginStroke(PaintStrokeInit(color: "#22e5ff", brushId: "neon-marker", seed: 9))
        let v2 = c.version
        s2.push([PenPoint(x: 256, y: 256, pressure: 1), PenPoint(x: 260, y: 256, pressure: 1)])
        let emDirty = c.dirtySince(v2)
        XCTAssertNotNil(emDirty)
        let maxW = emDirty?.map(\.width).max() ?? 0
        XCTAssertGreaterThanOrEqual(maxW, 1024)
        s2.cancel()
    }

    func testLenientDocumentLoadOnInvalidPointColorAndLiveStrokeEmitters() throws {
        let c = try PaintEditorController(width: 64, height: 64)
        _ = try c.setPointLight(x: 30, y: 32, color: "#336699")
        var saved = c.toJSON()
        if var l = saved["lighting"]?.objectValue, var pt = l["point"]?.objectValue {
            pt["color"] = .string("not-a-hex")
            l["point"] = .object(pt)
            saved["lighting"] = .object(l)
        }
        let loaded = try PaintEditorController(width: 16, height: 16)
        let problems = try loaded.loadJSON(.object(saved))
        XCTAssertTrue(problems.contains { $0.contains("lighting.point.color") })
        XCTAssertEqual(loaded.lighting.point?.color, DEFAULT_POINT_LIGHT.color)
        XCTAssertEqual(loaded.lighting.point?.x, 30)

        let liveCtrl = try PaintEditorController(width: 128, height: 128)
        _ = try liveCtrl.setLighting(azimuth: nil, elevation: nil, relief: nil, emissiveCast: 1.0)
        let sLive = try liveCtrl.beginStroke(PaintStrokeInit(color: "#ff5500", brushId: "neon-marker", seed: 11))
        sLive.push([PenPoint(x: 40, y: 40, pressure: 1), PenPoint(x: 60, y: 40, pressure: 1)])
        XCTAssertTrue(liveCtrl.extractSceneLightEmitters(nil, view: false).isEmpty)
        XCTAssertFalse(liveCtrl.extractSceneLightEmitters(nil, view: true).isEmpty)
        sLive.cancel()
    }

    /// A point light at zero intensity changes nothing, sculpt shadows included (`thick.ts`).
    func testZeroIntensityPointLightChangesNothing() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", brush: ["impasto": ["sculpt": 1]], seed: 5),
            points: [PenPoint(x: 50, y: 64, pressure: 1), PenPoint(x: 80, y: 64, pressure: 1)]
        )
        let before = c.compositePixels().data
        _ = try c.setPointLight(x: 64, y: 64, intensity: 0)
        XCTAssertEqual(c.compositePixels().data, before)
    }

    /// When a stroke changes the light emitters, the next view composite is a full one, not one
    /// limited to the stroke's grown dirty rect (`controller.ts` `compositeTiles`).
    func testEmitterChangeRecompositesEverything() throws {
        let c = try PaintEditorController(width: 1536, height: 256)
        _ = try c.paintStroke(PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", seed: 3), points: [PenPoint(x: 790, y: 120, pressure: 1), PenPoint(x: 796, y: 120, pressure: 1)])
        _ = try c.setLighting(azimuth: nil, elevation: nil, relief: nil, emissiveCast: 1.0)
        c.compositeTiles { _, _, _, _ in }
        XCTAssertEqual(c.viewEmittersKey, "")
        let s = try c.beginStroke(PaintStrokeInit(color: "#40c0ff", brushId: "neon-marker", seed: 2))
        s.push([PenPoint(x: 1400, y: 120, pressure: 1), PenPoint(x: 1480, y: 120, pressure: 1)])
        c.compositeTiles { _, _, _, _ in }
        XCTAssertNotEqual(c.viewEmittersKey, "")
        XCTAssertEqual(c.compositedEmitters[ObjectIdentifier(c.viewCompositor)], c.viewEmittersKey)
        s.cancel()
    }

    /// A light stroke's live light is converted once per push and reused between reads
    /// (`stroke.ts` `currentLight`), so the emitter cache can hit.
    func testLiveLightConvertedOncePerPush() throws {
        let c = try PaintEditorController(width: 256, height: 256)
        let s = try c.beginStroke(PaintStrokeInit(color: "#40c0ff", brushId: "neon-marker", seed: 2))
        s.push([PenPoint(x: 40, y: 120, pressure: 1), PenPoint(x: 90, y: 120, pressure: 1)])
        let session = try XCTUnwrap(c.liveStroke?.session)
        let first = try XCTUnwrap(session.currentLight())
        XCTAssertTrue(session.currentLight() === first)
        s.push([PenPoint(x: 140, y: 120, pressure: 1)])
        let second = try XCTUnwrap(session.currentLight())
        XCTAssertFalse(second === first)
        XCTAssertTrue(session.currentLight() === second)
        s.cancel()
    }
}
