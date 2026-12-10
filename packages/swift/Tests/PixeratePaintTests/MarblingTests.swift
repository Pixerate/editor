import PixerateCore
import XCTest
@testable import PixeratePaint

/// Marbling (#1084): the seeded generator, patterns and outline counts match the TS core, and the tools validate as it does.
final class MarblingTests: XCTestCase {
    func testRandomMatchesMulberry32() {
        var r = MarblingRandom(seed: 1)
        XCTAssertEqual(r.next(), 0.6270739405881613)
        XCTAssertEqual(r.next(), 0.002735721180215478)
        XCTAssertEqual(r.next(), 0.5274470399599522)
    }

    func testPatternOpsMatchTheCore() {
        let inks = ["#111111", "#222222"]
        let stone = marblingPatternOps("stone", 64, 48, inks, 7)
        XCTAssertEqual(stone.count, 110)
        XCTAssertEqual(stone[0], .drop(x: 0.749104, y: 2.973996, r: 4.370055, color: "#111111"))
        XCTAssertEqual(stone.last, .drop(x: 45.292781, y: 41.508671, r: 3.429751, color: "#222222"))
        let nonpareil = marblingPatternOps("nonpareil", 64, 48, inks, 7)
        XCTAssertEqual(nonpareil.count, 220)
        XCTAssertEqual(nonpareil.last, .move(.line, x: 0, y: 0, dx: 0, dy: 1, z: 5.76, c: 1.5))
        let feathered = marblingPatternOps("feathered", 64, 48, inks, 7)
        XCTAssertEqual(feathered.count, 461)
        XCTAssertEqual(feathered[0], .drop(x: 1.325453, y: 1.411765, r: 1.552941, color: "#111111"))
        XCTAssertEqual(feathered.last, .move(.line, x: 62.315789, y: 0, dx: 0, dy: 1, z: 8.64, c: 0.831384))
        XCTAssertEqual(advanceMarbling(EMPTY_MARBLING_STATE, marblingPatternOps("nonpareil", 64, 48, ["#111111"], 3)).points, 9127)
    }

    func testSavedBathRoundTripsAndRefusesBadOps() throws {
        let bath = MarblingBath(ground: "#f4efe4", ops: [marblingDrop(3, 4, 5, "#ABCDEF")] + marblingCombLines(Point2(x: 0, y: 0), Point2(x: 0, y: 10), 2, 4, 0.2, 3))
        let back = try marblingBathFromJSON(bath.json)
        XCTAssertEqual(back.ops, bath.ops)
        XCTAssertEqual(back.ops[0].color, "#abcdef")
        XCTAssertThrowsError(try readMarblingOp(["kind": "line", "x": 0, "y": 0, "dx": 1, "dy": 1, "z": 1, "c": 1])) {
            XCTAssertEqual(errorMessage($0), "a marbling direction must be a unit vector")
        }
        XCTAssertThrowsError(try readMarblingOp(["kind": "swirl"])) { XCTAssertEqual(errorMessage($0), "unknown marbling operation \"swirl\"") }
    }

    func testBrushFacetReadsAndClamps() {
        let b = normalizePaintBrush(["marbling": ["action": "drag", "tines": 99.4, "spacing": 1, "strength": 0.5]], nil)
        XCTAssertEqual(b.marbling, MarblingSettings(action: "drag", tines: 40, spacing: 2, strength: 0.5))
        XCTAssertNil(normalizePaintBrush(["marbling": .null], b).marbling)
        XCTAssertEqual(paintBrushSpecialties(b), ["marbling"])
    }

    func testToolsValidateAndRefuseOrdinaryBrushes() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        XCTAssertThrowsError(try c.dropMarblingInk(points: [Point2(x: 1, y: 1)], radius: 3, color: "#000000")) {
            XCTAssertTrue(errorMessage($0).hasSuffix("has no marbling bath; start one (start_marbling) first."))
        }
        let info = try c.startMarbling(ground: "#101820")
        XCTAssertEqual(info.ground, "#101820")
        XCTAssertThrowsError(try c.startMarbling()) { XCTAssertTrue(errorMessage($0).hasSuffix("already has a marbling bath; print it (print_marbling) first to start a new one.")) }
        XCTAssertThrowsError(try c.dropMarblingInk(points: [Point2(x: 1, y: 1)], radius: 0.5, color: "#000000")) {
            XCTAssertEqual(errorMessage($0), "radius 0.5 is out of range; use 1..2000 document pixels.")
        }
        let dropped = try c.dropMarblingInk(points: [Point2(x: 16, y: 16), Point2(x: 16, y: 16)], radius: 4, color: "#C8553D")
        XCTAssertEqual(dropped.dropped, 2)
        XCTAssertEqual(dropped.bath.inks.first?.color, "#c8553d")
        XCTAssertThrowsError(try c.dragMarbling(points: [Point2(x: 1, y: 1), Point2(x: 1, y: 1)])) { XCTAssertEqual(errorMessage($0), "The path does not move; give points that are apart.") }
        // An ordinary brush refuses the bath until it is printed.
        XCTAssertThrowsError(try c.paintStroke(PaintStrokeInit(), points: [PenPoint(x: 2, y: 2), PenPoint(x: 20, y: 20)])) {
            XCTAssertTrue(errorMessage($0).contains("is a marbling bath"))
        }
        let ink = try c.paintStroke(PaintStrokeInit(brushId: "ink-drop"), points: [PenPoint(x: 4, y: 4), PenPoint(x: 28, y: 4)])
        XCTAssertNotNil(ink.marbling)
        XCTAssertNil(ink.strokeId)
        XCTAssertEqual(try c.getMarbling().first?.drops, 2 + ink.marbling!)
        let printed = try c.printMarbling()
        XCTAssertEqual(printed.operations, 2 + ink.marbling!)
        XCTAssertTrue(try c.getMarbling().isEmpty)
        _ = try c.paintStroke(PaintStrokeInit(), points: [PenPoint(x: 2, y: 2), PenPoint(x: 20, y: 20)])
    }

    func testThumbnailsDifferPerMarblingPreset() throws {
        let paper = try PaintEditorController(width: 8, height: 8).doc.paper
        let thumbs = try ["ink-drop", "marbling-stylus", "marbling-comb", "wide-comb"].map { id -> [UInt8] in
            let c = try PaintEditorController(width: 8, height: 8)
            return try renderBrushThumbnail(XCTUnwrap(c.getBrush(id)), paper: paper, width: 96, height: 32, color: "#1d3557").data
        }
        XCTAssertEqual(Set(thumbs.map { $0.hashValue }).count, 4)
    }
}
