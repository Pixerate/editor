import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Sculptural heavy impasto (`impasto.sculpt` / `trowel` applicator / `ThickChannels.sculpt`):
/// cast shadows onto transparent background, dynamic relighting, marbled across-tip gradients,
/// collision creases, JSON round-trip, and classic `sculpt == 0` invariance.
final class PaintHeavyImpastoTests: XCTestCase {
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

    /// Sculpted paint shades pixels up to `SCULPT_LIGHT_REACH` away (cast shadow, AO): a live
    /// stroke's dirty rectangles must reach that far, or the view keeps stale shading there.
    func testLiveSculptStrokeDirtiesAsFarAsItsShadow() throws {
        func dirty(_ sculpt: Double) throws -> (Int, Int, Int, Int) {
            let c = try PaintEditorController(width: 256, height: 256)
            var i = PaintStrokeInit(brushId: "heavy-mound", brush: ["impasto": ["sculpt": .number(sculpt)]], seed: 3)
            i.snapToPerspective = false
            let live = try c.beginStroke(i)
            let before = c.version
            live.push((0..<8).map { PenPoint(x: 120 + Double($0) * 2, y: 128, pressure: 1) })
            let d = try XCTUnwrap(c.dirtySince(before))
            try live.end()
            XCTAssertFalse(d.isEmpty)
            return (d.map(\.x).min()!, d.map(\.y).min()!, d.map { $0.x + $0.width }.max()!, d.map { $0.y + $0.height }.max()!)
        }
        let classic = try dirty(0)
        let sculpted = try dirty(1)
        let r = SCULPT_LIGHT_REACH
        XCTAssertTrue(sculpted == (classic.0 - r, classic.1 - r, classic.2 + r, classic.3 + r), "\(sculpted) vs \(classic) padded by \(r)")
    }

    func testPresetsExposeSculptControlsAndTrowelApplicator() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        for id in ["heavy-impasto", "heavy-trowel", "heavy-mound"] {
            let b = try XCTUnwrap(c.getBrush(id), id)
            XCTAssertEqual(b.engine, "impasto")
            XCTAssertGreaterThanOrEqual(b.impasto.sculpt, 0.95)
            XCTAssertGreaterThanOrEqual(b.impasto.thickness, 0.9)
            let controls = try XCTUnwrap(brushEngineControls(b))
            XCTAssertTrue(controls.impastoTool)
            XCTAssertTrue(controls.sliders.contains { $0.path == "impasto.sculpt" })
        }
        XCTAssertEqual(c.getBrush("heavy-impasto")?.impasto.tool, "trowel")
        XCTAssertEqual(c.getBrush("heavy-trowel")?.impasto.tool, "trowel")
        XCTAssertEqual(c.getBrush("heavy-trowel")?.paint?.map.by, "across-tip")
        XCTAssertEqual(c.getBrush("heavy-mound")?.impasto.tool, "tube")
    }

    func testHeavyTrowelDepositsMarbledAcrossTipRibbons() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: layerId, brushId: "heavy-trowel", seed: 19),
            points: [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
        )
        let layer = try XCTUnwrap(findLayer(c.doc.layers, layerId)?.layer)
        let raw = readRegion(layer.pixelSurface, RasterRect(x: 0, y: 0, width: 128, height: 128))
        var samples: [(Int, Int, Int)] = []
        for sy in [40, 56, 66, 86] {
            let i = (sy * 128 + 64) * 4
            XCTAssertGreaterThan(raw[i + 3], 200)
            samples.append((Int(raw[i]), Int(raw[i + 1]), Int(raw[i + 2])))
        }
        let spread1 = abs(samples[0].0 - samples[1].0) + abs(samples[0].2 - samples[1].2)
        let spread2 = abs(samples[1].2 - samples[2].2) + abs(samples[2].0 - samples[3].0)
        XCTAssertGreaterThan(max(spread1, spread2), 80)
    }

    func testCastShadowsRelightingAndJsonPersistence() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.setLighting(azimuth: 315, elevation: 25, relief: 1)
        _ = try c.setColor("#cf9545")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: layerId, brushId: "heavy-mound", seed: 12),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        let rawSurface = try XCTUnwrap(findLayer(c.doc.layers, layerId)?.layer.pixelSurface)
        let raw = readRegion(rawSurface, RasterRect(x: 0, y: 0, width: 128, height: 128))
        let litSurface = try XCTUnwrap(findLayer(c.litLayers(c.doc.layers), layerId)?.layer.pixelSurface)
        let lit = readRegion(litSurface, RasterRect(x: 0, y: 0, width: 128, height: 128))

        var downRightShadows = 0
        for y in 64..<118 {
            for x in 64..<118 {
                let i = (y * 128 + x) * 4
                if raw[i + 3] == 0 && lit[i + 3] > 0 { downRightShadows += 1 }
            }
        }
        XCTAssertGreaterThan(downRightShadows, 20)

        let hBefore = fnv1a(c.compositePixels().data)
        _ = try c.setLighting(azimuth: 135, elevation: 25, relief: 1)
        let hAfter = fnv1a(c.compositePixels().data)
        XCTAssertNotEqual(hAfter.hash, hBefore.hash)

        let saved = c.toJSON()
        let reopened = try PaintEditorController(width: 128, height: 128)
        _ = try reopened.loadJSON(.object(saved))
        XCTAssertEqual(fnv1a(reopened.compositePixels().data).hash, hAfter.hash)
        XCTAssertGreaterThan(reopened.doc.thick?.get(layerId)?.sculpt?.tiles.count ?? 0, 0)

        let flat = try c.flattenRelief(layerId)
        XCTAssertEqual(flat["flattened"]?.boolValue, true)
        XCTAssertNil(c.doc.thick?.get(layerId))
    }

    func testClassicImpastoLeavesSculptChannelUnset() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.setColor("#cf9545")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: layerId, brushId: "paint-tube", seed: 12),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        XCTAssertNil(c.doc.thick?.get(layerId)?.sculpt)
    }
}
