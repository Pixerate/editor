import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Water-ripple distortion paint (`marks.kind: "ripple"`, `engine: "ripple"`):
/// TS-matching FNV-1a composite parity, multi-layer targeting & locks, single-step undo/redo,
/// and view-only outward wavefront animation.
final class PaintRippleTests: XCTestCase {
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

    private func regionHash(_ c: PaintEditorController, _ id: String, _ w: Int = 128, _ h: Int = 128) -> (hash: UInt32, sum: Int) {
        fnv1a(readRegion(layerSurface(c, id), RasterRect(x: 0, y: 0, width: w, height: h)))
    }

    private func buildParityScene() throws -> PaintEditorController {
        let c = try PaintEditorController(width: 128, height: 128)
        let l1 = try XCTUnwrap(c.doc.activeLayerId)
        let l2 = try c.addLayer(name: "Overlay").id
        _ = try c.setColor("#1d4ed8")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: l1, brushId: "ink-pen", brush: ["tip": ["size": 42]]),
            points: [PenPoint(x: 18, y: 42, pressure: 1), PenPoint(x: 110, y: 42, pressure: 1)]
        )
        _ = try c.setColor("#f59e0b")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: l1, brushId: "ink-pen", brush: ["tip": ["size": 42]]),
            points: [PenPoint(x: 18, y: 84, pressure: 1), PenPoint(x: 110, y: 84, pressure: 1)]
        )
        _ = try c.setColor("#ef4444")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: l2, brushId: "ink-pen", brush: ["tip": ["size": 22]]),
            points: [PenPoint(x: 64, y: 20, pressure: 1), PenPoint(x: 64, y: 108, pressure: 1)]
        )
        try c.setActiveLayer(l2)
        return c
    }

    func testCompositeParityWithTypeScriptCore() throws {
        let c1 = try buildParityScene()
        let res1 = try c1.paintStroke(
            PaintStrokeInit(brushId: "water-ripple", brush: ["marks": ["kind": "ripple", "duration": 0]]),
            points: [
                PenPoint(x: 32, y: 64, pressure: 0.9),
                PenPoint(x: 64, y: 60, pressure: 1.0),
                PenPoint(x: 96, y: 68, pressure: 0.85),
            ]
        )
        XCTAssertEqual(res1.ripple?.shape, "open")
        let h1 = fnv1a(c1.compositePixels().data)
        XCTAssertEqual(h1.hash, 3657221806)
        XCTAssertEqual(h1.sum, 12092543)

        let c2 = try buildParityScene()
        let res2 = try c2.paintStroke(
            PaintStrokeInit(brushId: "shockwave-ripple", brush: ["marks": ["kind": "ripple", "duration": 0]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1.0)]
        )
        XCTAssertEqual(res2.ripple?.shape, "point")
        let h2 = fnv1a(c2.compositePixels().data)
        XCTAssertEqual(h2.hash, 452286324)
        XCTAssertEqual(h2.sum, 12198465)
    }

    func testMultiLayerTargetingLocksAndSingleStepUndoRedo() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let bottomId = try XCTUnwrap(c.doc.activeLayerId)
        let lockedId = try c.addLayer(name: "Locked").id
        let middleId = try c.addLayer(name: "Middle").id
        let topId = try c.addLayer(name: "Top").id

        _ = try c.setColor("#dc2626")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: bottomId, brushId: "ink-pen", brush: ["tip": ["size": 70]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        _ = try c.setColor("#16a34a")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: lockedId, brushId: "ink-pen", brush: ["tip": ["size": 60]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        _ = try c.setColor("#2563eb")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: middleId, brushId: "ink-pen", brush: ["tip": ["size": 50]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        _ = try c.setColor("#eab308")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: topId, brushId: "ink-pen", brush: ["tip": ["size": 40]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )

        _ = try c.updateLayer(lockedId, ["locks": ["pixels": true]])
        try c.setActiveLayer(middleId)

        let lockedBefore = regionHash(c, lockedId)
        let topBefore = regionHash(c, topId)
        let bottomBefore = regionHash(c, bottomId)
        let middleBefore = regionHash(c, middleId)

        let res = try c.paintStroke(
            PaintStrokeInit(brushId: "water-ripple", brush: ["tip": ["size": 22], "marks": ["kind": "ripple", "reach": 4.5, "duration": 0]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )

        XCTAssertEqual(res.layerId, middleId)
        XCTAssertEqual(res.ripple?.layers, [bottomId, middleId])
        XCTAssertEqual(res.ripple?.skippedLayers, [lockedId])
        XCTAssertGreaterThan(res.ripple?.maxDisplacement ?? 0, 2)

        XCTAssertEqual(regionHash(c, lockedId).hash, lockedBefore.hash)
        XCTAssertEqual(regionHash(c, topId).hash, topBefore.hash)
        XCTAssertNotEqual(regionHash(c, bottomId).hash, bottomBefore.hash)
        XCTAssertNotEqual(regionHash(c, middleId).hash, middleBefore.hash)

        let bottomAfter = regionHash(c, bottomId)
        let middleAfter = regionHash(c, middleId)

        _ = c.undo()
        XCTAssertEqual(regionHash(c, bottomId).hash, bottomBefore.hash)
        XCTAssertEqual(regionHash(c, middleId).hash, middleBefore.hash)

        _ = c.redo()
        XCTAssertEqual(regionHash(c, bottomId).hash, bottomAfter.hash)
        XCTAssertEqual(regionHash(c, middleId).hash, middleAfter.hash)
    }

    func testOutwardWaveAnimationProgressesAndCancelsOnUndo() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let layerId = try XCTUnwrap(c.doc.activeLayerId)
        _ = try c.setColor("#2563eb")
        _ = try c.paintStroke(
            PaintStrokeInit(layerId: layerId, brushId: "ink-pen", brush: ["tip": ["size": 70]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        let before = layerSurface(c, layerId)

        let res = try c.paintStroke(
            PaintStrokeInit(brushId: "water-ripple", brush: ["tip": ["size": 22], "marks": ["kind": "ripple", "duration": 1.0]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        XCTAssertNotNil(res.strokeId)
        XCTAssertTrue(c.hasActiveRippleAnimations())

        _ = c.stepRippleAnimations(0)
        let s0 = try XCTUnwrap(c.rippleAnimationSurface(layerId))
        XCTAssertEqual(
            readRegion(s0, RasterRect(x: 0, y: 0, width: 128, height: 128)),
            readRegion(before, RasterRect(x: 0, y: 0, width: 128, height: 128))
        )

        XCTAssertTrue(c.stepRippleAnimations(500))
        let sMid = try XCTUnwrap(c.rippleAnimationSurface(layerId))
        XCTAssertFalse(sMid === before)
        XCTAssertNotEqual(
            fnv1a(readRegion(sMid, RasterRect(x: 0, y: 0, width: 128, height: 128))).hash,
            fnv1a(readRegion(before, RasterRect(x: 0, y: 0, width: 128, height: 128))).hash
        )

        XCTAssertTrue(c.stepRippleAnimations(1100))
        XCTAssertFalse(c.hasActiveRippleAnimations())
        XCTAssertNil(c.rippleAnimationSurface(layerId))

        // Undo cancels an active ripple animation cleanly
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "water-ripple", brush: ["tip": ["size": 22], "marks": ["kind": "ripple", "duration": 2.0]]),
            points: [PenPoint(x: 64, y: 64, pressure: 1)]
        )
        _ = c.stepRippleAnimations(0)
        XCTAssertTrue(c.hasActiveRippleAnimations())
        _ = c.undo()
        XCTAssertFalse(c.hasActiveRippleAnimations())
    }

    /// Every ink, ferrofluid and reflection channel moves with the paint, to the same bytes as the TypeScript core.
    func testMovesInkFerrofluidAndReflectionChannels() throws {
        let cases: [(brushId: String, hash: UInt32, channel: (PaintDocumentState, String) -> TiledSurface?)] = [
            ("uv-marker", 2810305657, { $0.fluor?.get($1) }),
            ("thermo-ink", 3448157981, { $0.thermo?.get($1) }),
            ("sun-ink", 868022358, { $0.chroma?.get($1) }),
            ("glow-paint", 427113094, { $0.phosphor?.get($1) }),
            ("ferrofluid", 3473171051, { $0.ferro?.get($1) }),
            ("liquid-metal", 3669815576, { $0.thick?.get($1)?.reflection }),
        ]
        for entry in cases {
            let c = try PaintEditorController(width: 128, height: 128)
            let layerId = try XCTUnwrap(c.doc.activeLayerId)
            _ = try c.setColor("#22c55e")
            _ = try c.paintStroke(
                PaintStrokeInit(brushId: entry.brushId, brush: ["tip": ["size": 30]]),
                points: [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
            )
            let before = try XCTUnwrap(entry.channel(c.doc, layerId), entry.brushId)
            let r = try c.paintStroke(
                PaintStrokeInit(brushId: "water-ripple", brush: ["tip": ["size": 20], "marks": ["kind": "ripple", "reach": 4, "amplitude": 0.7, "duration": 0]]),
                points: [PenPoint(x: 64, y: 78, pressure: 1)]
            )
            XCTAssertEqual(r.ripple?.layers, [layerId], entry.brushId)
            let after = try XCTUnwrap(entry.channel(c.doc, layerId), entry.brushId)
            XCTAssertEqual(fnv1a(readRegion(after, RasterRect(x: 0, y: 0, width: 128, height: 128))).hash, entry.hash, entry.brushId)
            _ = c.undo()
            XCTAssertTrue(entry.channel(c.doc, layerId) === before, entry.brushId)
        }
    }
}
