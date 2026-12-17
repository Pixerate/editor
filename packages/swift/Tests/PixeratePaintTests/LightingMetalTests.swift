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
}
