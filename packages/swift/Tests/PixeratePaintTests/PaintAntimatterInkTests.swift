import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Antimatter blasts burn smart inks and ferrofluid with the paint, to the same bytes as the TypeScript core.
final class PaintAntimatterInkTests: XCTestCase {
    private func fnv1a(_ bytes: [UInt8]) -> UInt32 {
        bytes.reduce(0x811c9dc5) { ($0 ^ UInt32($1)) &* 0x01000193 }
    }

    func testBurnsInkAndFerrofluidChannels() throws {
        let cases: [(brushId: String, hash: UInt32, channel: (PaintDocumentState, String) -> TiledSurface?)] = [
            ("fluorescent-marker", 496422139, { $0.fluor?.get($1) }),
            ("thermo-ink", 192892421, { $0.thermo?.get($1) }),
            ("sun-ink", 385428205, { $0.chroma?.get($1) }),
            ("glow-paint", 931300223, { $0.phosphor?.get($1) }),
            ("ferrofluid", 784450114, { $0.ferro?.get($1) }),
        ]
        for entry in cases {
            let c = try PaintEditorController(width: 128, height: 128)
            let id = try XCTUnwrap(c.doc.activeLayerId)
            _ = try c.setColor("#22c55e")
            _ = try c.paintStroke(
                PaintStrokeInit(brushId: entry.brushId, brush: ["tip": ["size": 30]]),
                points: [PenPoint(x: 24, y: 64, pressure: 1), PenPoint(x: 104, y: 64, pressure: 1)]
            )
            let before = try XCTUnwrap(entry.channel(c.doc, id), entry.brushId)
            let r = try c.paintStroke(
                PaintStrokeInit(brushId: "antimatter", brush: ["tip": ["size": 16], "antimatter": ["annihilate": 0.5, "sparks": 0, "duration": 0]]),
                points: [PenPoint(x: 64, y: 64, pressure: 1)]
            )
            XCTAssertEqual(r.antimatter?.layers, [id], entry.brushId)
            let after = try XCTUnwrap(entry.channel(c.doc, id), entry.brushId)
            XCTAssertEqual(fnv1a(readRegion(after, RasterRect(x: 0, y: 0, width: 128, height: 128))), entry.hash, entry.brushId)
            _ = c.undo()
            XCTAssertTrue(entry.channel(c.doc, id) === before, entry.brushId)
        }
    }

    func testRemovesAChannelBurnedToNothing() throws {
        let c = try PaintEditorController(width: 128, height: 128)
        let id = try XCTUnwrap(c.doc.activeLayerId)
        let point = [PenPoint(x: 64, y: 64, pressure: 1)]
        _ = try c.paintStroke(PaintStrokeInit(brushId: "ferrofluid", brush: ["tip": ["size": 12]]), points: point)
        XCTAssertNotNil(c.doc.ferro?.get(id))
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "antimatter", brush: ["tip": ["size": 60], "antimatter": ["annihilate": 1, "sparks": 0, "duration": 0, "threshold": 0.01]]),
            points: point
        )
        XCTAssertNil(c.doc.ferro?.get(id))
        XCTAssertNil(c.doc.ferroSettings?.get(id))
    }
}
