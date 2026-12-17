import Foundation
import XCTest
@testable import PixeratePaint
import PixerateCore
import PixerateRaster

final class LightingMetalTests: XCTestCase {
    private func engine() throws -> ThickLightingMetalEngine {
        let (engine, support) = ThickLightingMetalEngine.create()
        guard let engine else { throw XCTSkip(support.reason ?? "No Metal device") }
        return engine
    }

    private func makeSceneTiles(width w: Int, height h: Int) -> (color: [UInt8], height: [UInt8], material: [UInt8], sculpt: [UInt8], emitters: [LightEmitter]) {
        var c = [UInt8](repeating: 0, count: w * h * 4)
        var hm = [UInt8](repeating: 0, count: w * h)
        var m = [UInt8](repeating: 0, count: w * h * 4)
        var sc = [UInt8](repeating: 0, count: w * h)

        for y in 0..<h {
            for x in 0..<w {
                let dx = Double(x) + 0.5 - Double(w) * 0.5
                let dy = Double(y) + 0.5 - Double(h) * 0.5
                let d = hypot(dx, dy)
                let p = y * w + x
                let i = p * 4
                c[i] = 36; c[i + 1] = 40; c[i + 2] = 48; c[i + 3] = 255
                if d < 52 {
                    let ridge = (1.0 - d / 52.0).squareRoot()
                    hm[p] = UInt8(min(255, Int((ridge * 220.0).rounded())))
                    c[i] = 212; c[i + 1] = 134; c[i + 2] = 62; c[i + 3] = 255
                    m[i] = 185; m[i + 1] = 0; m[i + 2] = 0; m[i + 3] = 255
                    sc[p] = 255
                }
            }
        }
        let emitters = [
            LightEmitter(x: 34, y: 34, z: 68, radius: 190, color: (1.0, 0.42, 0.08), hex: "#ff9922", intensity: 1.1, layerId: "L2"),
            LightEmitter(x: Double(w) - 34, y: Double(h) - 34, z: 68, radius: 190, color: (0.08, 0.78, 1.0), hex: "#22e5ff", intensity: 1.1, layerId: "L2"),
        ]
        return (c, hm, m, sc, emitters)
    }

    func testMetalMatchesCpuAcrossDirectionalPointAndEmissiveModes() throws {
        let gpu = try engine()
        let w = 256, h = 256
        let s = makeSceneTiles(width: w, height: h)

        let modes: [(String, PaintLighting, [LightEmitter])] = [
            ("directional", PaintLighting(azimuth: 315, elevation: 32, relief: 0.9), []),
            ("point", PaintLighting(azimuth: 315, elevation: 32, relief: 0.9, point: PaintPointLight(x: 54, y: 48, z: 72, color: "#fff0d0", intensity: 1.8, radius: 220)), []),
            ("emissive", PaintLighting(azimuth: 315, elevation: 32, relief: 0.9, emissiveCast: 1.0), s.emitters),
        ]

        for (label, lighting, emitters) in modes {
            let cpuOut = lightTile(s.color, s.height, { _, _ in nil }, s.material, lighting, nil, DEFAULT_VIEW_TILT, (0, 0), nil, nil, nil, LayerOffset(x: 0, y: 0), s.sculpt, nil, nil, nil, emitters)
            let gpuOut = gpu.render(width: w, height: h, color: s.color, heightMap: s.height, material: s.material, sculpt: s.sculpt, lighting: lighting, emitters: emitters)
            XCTAssertNotNil(gpuOut, "\(label) GPU output should exist")
            guard let gpuOut else { continue }

            var diffSum = 0.0
            for idx in stride(from: 0, to: cpuOut.count, by: 4) {
                for ch in 0..<3 {
                    diffSum += abs(Double(cpuOut[idx + ch]) - Double(gpuOut[idx + ch]))
                }
            }
            let meanDiff = diffSum / Double(w * h * 3)
            XCTAssertLessThan(meanDiff, 3.0, "\(label) GPU vs CPU mean error was \(meanDiff)")
        }
    }

    func testInteractiveRelightingExceeds60FpsAt512() throws {
        let gpu = try engine()
        let w = 512, h = 512
        let s = makeSceneTiles(width: w, height: h)
        let baseLight = PaintLighting(azimuth: 315, elevation: 32, relief: 0.9, point: PaintPointLight(x: 120, y: 120, z: 85, color: "#fff2d8", intensity: 1.8, radius: 320))
        // Warmup upload + first pass
        _ = gpu.render(width: w, height: h, color: s.color, heightMap: s.height, material: s.material, sculpt: s.sculpt, lighting: baseLight)

        var totalMs = 0.0
        let frames = 20
        for i in 0..<frames {
            var moved = baseLight
            moved.point?.x = Double(100 + i * 15)
            let t0 = CFAbsoluteTimeGetCurrent()
            let out = gpu.render(width: w, height: h, color: nil, heightMap: nil, material: nil, sculpt: nil, lighting: moved)
            totalMs += (CFAbsoluteTimeGetCurrent() - t0) * 1000.0
            XCTAssertNotNil(out)
        }
        let avgMs = totalMs / Double(frames)
        XCTAssertLessThan(avgMs, 16.6, "512x512 Metal relighting averaged \(avgMs)ms (target < 16.6ms for 60fps)")
    }

    func testControllerCompositeTilesUsesMetalWithoutReuploadingOnDrag() throws {
        let gpu = try engine()
        let c = try PaintEditorController(width: 128, height: 128)
        c.lightingMetalEngine = gpu
        _ = try c.paintStroke(
            PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", seed: 7),
            points: [PenPoint(x: 64, y: 64, pressure: 1), PenPoint(x: 70, y: 64, pressure: 1)]
        )
        _ = try c.setPointLight(x: 32, y: 32, z: 72, color: "#fff2d8", intensity: 1.8, radius: 180)
        let beforeFrames = gpu.framesRendered
        c.compositeTiles { _, _, _, _ in }
        let afterFirst = gpu.framesRendered
        XCTAssertEqual(c.thickLightingGPUStatus.renderer, "metal")
        XCTAssertGreaterThan(afterFirst, beforeFrames)

        // Dragging the point light should reuse cached layer textures and increment framesRendered
        for step in 1...3 {
            _ = try c.setPointLight(x: Double(32 + step * 16), y: 40)
            c.compositeTiles { _, _, _, _ in }
        }
        XCTAssertEqual(gpu.framesRendered, afterFirst + 3)

        // Export path (compositePixels) stays deterministic CPU and does not run Metal
        let beforeCpu = gpu.framesRendered
        _ = c.compositePixels()
        XCTAssertEqual(gpu.framesRendered, beforeCpu)
    }

    /// A region render after a partial upload gives exactly the pixels a full upload and render
    /// of the same data gives there (`lighting-gpu.ts` incremental relighting).
    func testRegionUpdateAndRenderMatchFullRender() throws {
        let gpu = try engine()
        let w = 256, h = 192
        var s = makeSceneTiles(width: w, height: h)
        let light = PaintLighting(azimuth: 300, elevation: 35, relief: 0.9, point: PaintPointLight(x: 90, y: 70, z: 72, color: "#fff0d0", intensity: 1.6, radius: 200))
        XCTAssertTrue(gpu.uploadLayer("t/a", surfaceKey: "1", width: w, height: h, color: s.color, heightMap: s.height, material: s.material, sculpt: s.sculpt))
        _ = gpu.renderLayer("t/a", origin: (0, 0), lighting: light)
        // Change a 40×30 patch, upload only it, relight a region around it.
        let patch = RasterRect(x: 150, y: 100, width: 40, height: 30)
        for y in patch.y..<(patch.y + patch.height) {
            for x in patch.x..<(patch.x + patch.width) {
                s.height[y * w + x] = 200
                s.color[(y * w + x) * 4] = 30
            }
        }
        func crop(_ px: [UInt8], _ r: RasterRect, _ ch: Int) -> [UInt8] {
            var out: [UInt8] = []
            for y in r.y..<(r.y + r.height) { out += px[((y * w + r.x) * ch)..<((y * w + r.x + r.width) * ch)] }
            return out
        }
        XCTAssertTrue(gpu.updateLayerRegion("t/a", surfaceKey: "2", region: patch, color: crop(s.color, patch, 4), heightMap: crop(s.height, patch, 1), material: crop(s.material, patch, 4), sculpt: crop(s.sculpt, patch, 1)))
        XCTAssertTrue(gpu.hasLayer("t/a", surfaceKey: "2"))
        let region = RasterRect(x: 100, y: 50, width: 140, height: 130)
        let part = try XCTUnwrap(gpu.renderLayer("t/a", origin: (0, 0), lighting: light, region: region))
        XCTAssertEqual(part.count, region.width * region.height * 4)
        XCTAssertTrue(gpu.uploadLayer("t/b", surfaceKey: "x", width: w, height: h, color: s.color, heightMap: s.height, material: s.material, sculpt: s.sculpt))
        let whole = try XCTUnwrap(gpu.renderLayer("t/b", origin: (0, 0), lighting: light))
        XCTAssertEqual(part, crop(whole, region, 4))
        // A region outside the layer, or a channel that appears, is refused rather than half applied.
        XCTAssertNil(gpu.renderLayer("t/a", origin: (0, 0), lighting: light, region: RasterRect(x: 200, y: 0, width: 100, height: 10)))
        XCTAssertFalse(gpu.updateLayerRegion("t/a", surfaceKey: "3", region: patch, color: crop(s.color, patch, 4), heightMap: crop(s.height, patch, 1), material: nil, sculpt: crop(s.sculpt, patch, 1)))
        gpu.removeLayers("t/")
        XCTAssertEqual(gpu.layerKeys(""), [])
    }

    /// Editors sharing the engine keep their layers in their own slots, and free them when a layer
    /// or the editor goes away; the memory budget refuses layers past it.
    func testSlotsPerEditorFreedOnRemovalAndBudget() throws {
        let gpu = try engine()
        let a = try PaintEditorController(width: 256, height: 256)
        let b = try PaintEditorController(width: 256, height: 256)
        a.lightingMetalEngine = gpu
        b.lightingMetalEngine = gpu
        // Same layer ids in both editors (one opened from the other): they must not share textures.
        _ = try b.loadJSON(.object(a.toJSON()))
        XCTAssertEqual(a.doc.activeLayerId, b.doc.activeLayerId)
        for c in [a, b] {
            _ = try c.paintStroke(PaintStrokeInit(color: "#d4863e", brushId: "heavy-mound", seed: 3), points: [PenPoint(x: 64, y: 64, pressure: 1), PenPoint(x: 70, y: 64, pressure: 1)])
            _ = try c.setPointLight(x: 40, y: 40)
            c.compositeTiles { _, _, _, _ in }
        }
        XCTAssertEqual(gpu.layerKeys("").count, 2)
        let extra = try a.addLayer(name: "Extra")
        _ = try a.paintStroke(PaintStrokeInit(layerId: extra.id, color: "#3366aa", brushId: "heavy-mound", seed: 4), points: [PenPoint(x: 150, y: 150, pressure: 1), PenPoint(x: 156, y: 150, pressure: 1)])
        a.compositeTiles { _, _, _, _ in }
        XCTAssertEqual(gpu.layerKeys(a.lightingGpuOwner).count, 2)
        _ = try a.removeLayer(extra.id)
        a.compositeTiles { _, _, _, _ in }
        XCTAssertEqual(gpu.layerKeys(a.lightingGpuOwner).count, 1)
        XCTAssertEqual(gpu.layerKeys(b.lightingGpuOwner).count, 1)
        let bOwner = b.lightingGpuOwner
        gpu.removeLayers(a.lightingGpuOwner)
        XCTAssertEqual(gpu.layerKeys("").count, 1)
        XCTAssertEqual(gpu.layerKeys(bOwner).count, 1)
        gpu.removeLayers(bOwner)

        let big = [UInt8](repeating: 0, count: 4096 * 4096 * 4), bigH = [UInt8](repeating: 0, count: 4096 * 4096)
        var accepted = 0
        for i in 0..<4 where gpu.uploadLayer("budget/\(i)", surfaceKey: "k", width: 4096, height: 4096, color: big, heightMap: bigH) { accepted += 1 }
        XCTAssertEqual(accepted, 3)
        XCTAssertNotNil(gpu.uploadRefusal)
        gpu.removeLayers("budget/")
    }
}
