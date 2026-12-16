import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Undead returns (#834, `chaos`): a stroke seeps back unevenly, from seed points along its path,
/// different each return and the same under the same seed, as in `paint-editor-undead.test.ts`.
final class PaintUndeadReturnTests: XCTestCase {
    private let width = 96
    private let height = 64

    /// The layer's alpha over the canvas as a mask (alpha > 0).
    private func mask(_ c: PaintEditorController) throws -> [Int] {
        let id = try XCTUnwrap(c.doc.activeLayerId)
        let px = readRegion(findLayer(c.doc.layers, id)!.layer.pixelSurface, RasterRect(x: 0, y: 0, width: width, height: height))
        return stride(from: 3, to: px.count, by: 4).map { px[$0] > 0 ? 1 : 0 }
    }

    private func area(_ m: [Int]) -> Int { m.reduce(0, +) }
    private func diff(_ a: [Int], _ b: [Int]) -> Int { zip(a, b).filter { $0 != $1 }.count }

    /// Paints a grave-ink stroke, erases it and lets it come back `times` times.
    private func returns(chaos: Double, times: Int, seed: Int = 1) throws -> (original: [Int], back: [[Int]], ids: [[JSONValue]]) {
        let c = try PaintEditorController(width: Double(width), height: Double(height))
        let undead: JSONValue = ["rise": 1, "lives": 9, "fade": 0, "chaos": .number(chaos)]
        _ = try c.paintStroke(
            PaintStrokeInit(brushId: "grave-ink", brush: ["undead": undead], seed: seed),
            points: [PenPoint(x: 20, y: 20, pressure: 1), PenPoint(x: 48, y: 40, pressure: 1), PenPoint(x: 76, y: 24, pressure: 1)]
        )
        let original = try mask(c)
        var back: [[Int]] = []
        var ids: [[JSONValue]] = []
        for i in 0..<times {
            _ = try c.paintStroke(
                PaintStrokeInit(brushId: "eraser-hard", brush: ["tip": ["size": 60]], seed: 50 + i),
                points: [PenPoint(x: 10, y: 32, pressure: 1), PenPoint(x: 86, y: 32, pressure: 1)]
            )
            let erased = try mask(c)
            XCTAssertEqual(area(erased), 0)
            let res = try c.advanceUndead(seconds: 1)
            let risen = try XCTUnwrap(res["risen"]?.arrayValue?.first?.objectValue)
            ids.append(try XCTUnwrap(risen["riseStrokeIds"]?.arrayValue))
            back.append(try mask(c))
        }
        return (original, back, ids)
    }

    func testChaosZeroComesBackExactly() throws {
        let r = try returns(chaos: 0, times: 2)
        XCTAssertEqual(r.back[0], r.original)
        XCTAssertEqual(r.back[1], r.original)
        XCTAssertEqual(r.ids[0].count, 1)
    }

    func testCoversTheStrokeButNotExactlyAndDiffersEachTime() throws {
        let r = try returns(chaos: 0.7, times: 3)
        let a = Double(area(r.original))
        for m in r.back {
            XCTAssertGreaterThan(Double(area(m)) / a, 0.75)
            XCTAssertLessThan(Double(area(m)) / a, 1.5)
            XCTAssertGreaterThan(Double(zip(m, r.original).filter { $0 == 1 && $1 == 1 }.count) / a, 0.6)
            XCTAssertGreaterThan(Double(diff(m, r.original)), a * 0.1)
        }
        XCTAssertGreaterThan(Double(diff(r.back[0], r.back[1])), a * 0.1)
        XCTAssertGreaterThan(Double(diff(r.back[1], r.back[2])), a * 0.1)
        XCTAssertGreaterThan(r.ids[0].count, 2)
    }

    func testSameSeedSameReturn() throws {
        let a = try returns(chaos: 0.7, times: 2)
        let b = try returns(chaos: 0.7, times: 2)
        XCTAssertEqual(a.back, b.back)
        XCTAssertEqual(a.ids, b.ids)
        let other = try returns(chaos: 0.7, times: 1, seed: 9)
        XCTAssertGreaterThan(diff(other.back[0], a.back[0]), 0)
    }

    /// The pieces match the TypeScript core number for number (values from `undeadReturnPieces` there).
    func testPiecesMatchTypeScript() {
        let path = undeadSmoothedPath([PenPoint(x: 20, y: 20, pressure: 1), PenPoint(x: 48, y: 40, pressure: 0.5), PenPoint(x: 76, y: 24, pressure: 1)], 0.35, 0.2)
        XCTAssertEqual(path, [PenPoint(x: 20, y: 20, pressure: 1), PenPoint(x: 38.2, y: 33, pressure: 0.6), PenPoint(x: 62.77, y: 27.15, pressure: 0.92), PenPoint(x: 76, y: 24, pressure: 0.92)])
        XCTAssertEqual(undeadReturnSeed(1, 2), 3_129_768_940)
        let pieces = undeadReturnPieces(path, size: 8, chaos: 0.7, seed: 1, n: 2)
        XCTAssertEqual(pieces.map { "\($0.kind)\($0.points.count)" }, ["fragment9", "fragment8", "tendril6", "tendril6"])
        XCTAssertEqual(pieces[0].points[3], PenPoint(x: 30.328469400006252, y: 25.72961580484922, pressure: 0.79013021866052))
        XCTAssertEqual(pieces[3].points[5], PenPoint(x: 58.88804047860518, y: 39.080042190095185, pressure: 0.7893644469885702))
        XCTAssertEqual(undeadReturnPieces(path, size: 8, chaos: 0, seed: 1, n: 2), [UndeadPiece(kind: "fragment", points: path, size: 1, exits: [])])
    }
}
