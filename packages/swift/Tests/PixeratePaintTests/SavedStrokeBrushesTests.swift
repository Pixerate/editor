import Foundation
import PixerateCore
import XCTest
@testable import PixeratePaint

/// Saving strokes migrates each distinct brush once (`BrushMigrations`): the saved log is exactly
/// what migrating every stroke's brush on its own gives.
final class SavedStrokeBrushesTests: XCTestCase {
    private func brushes() throws -> [PaintBrush] {
        let all = try PaintEditorController(width: 32, height: 32, paperPreset: "smooth").brushes
        XCTAssertGreaterThan(all.count, 12)
        return Array(all.prefix(12))
    }

    func testSavingWithMigrationsMatchesMigratingEachStroke() throws {
        let bs = try brushes()
        // Runs of one brush, brushes coming back after others, and more brushes than the cache keeps.
        let order = [0, 0, 0, 1, 1, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 11, 11, 3]
        let strokes = order.enumerated().map { i, b in
            RecordedStroke(id: "s\(i)", layerId: "a", brush: bs[b], color: "#336699", points: [PenPoint(x: Double(i), y: 1)], seed: i)
        }
        let migrations = BrushMigrations(capacity: 4)
        XCTAssertEqual(strokes.map { strokeToJSON($0, migrations: migrations) }, strokes.map { strokeToJSON($0) })
        let doc = PaintDocumentState(canvas: PaintCanvas(width: 32, height: 32, dpi: 300), paper: normalizePaper([:]), layers: [], activeLayerId: nil, strokes: strokes)
        XCTAssertEqual(savedStrokeLog(doc, .all), .array(strokes.map { strokeToJSON($0) }))
    }

    func testARecordedStrokeKeepsItsEngineBrush() throws {
        let b = try XCTUnwrap(try brushes().first)
        let s = RecordedStroke(id: "s", layerId: "a", brush: b, color: "#000000", points: [PenPoint(x: 0, y: 0)], seed: 1)
        XCTAssertEqual(recordedStrokeJSON(s)["brush"], .object(b.json(builtin: false)))
        XCTAssertEqual(recordedStrokeJSON(s)["points"], strokeToJSON(s)["points"])
    }
}
