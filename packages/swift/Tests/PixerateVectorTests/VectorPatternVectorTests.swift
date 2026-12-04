import CryptoKit
import Foundation
import PixerateCore
import PixerateGeometry
import XCTest
@testable import PixerateVector

/// The TS core's own outputs for pattern paints (#568) beyond the `patterns` scenario
/// (`packages/core/tests/swift-vector-pattern-vectors.test.ts` writes
/// `Fixtures/vector-pattern-vectors.json`): tiling, motif flattening, sanitizing, paint
/// transforms, SVG export and import (our own patterns, foreign ones and `href` chains) and the
/// Lottie fill. Numbers compare within relative 1e-9, strings exactly, keys as sets.
final class VectorPatternVectorTests: XCTestCase {
    static let vectors: JSONValue = {
        let url = Bundle.module.url(forResource: "vector-pattern-vectors", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONValue.parse(try! Data(contentsOf: url))
    }()

    func mismatch(_ got: JSONValue, _ want: JSONValue, _ path: String = "") -> String? {
        switch (got, want) {
        case let (.number(g), .number(w)):
            if g == w || abs(g - w) <= 1e-9 * max(1, abs(g), abs(w)) { return nil }
            return "\(path): \(JSONValue.jsNumber(g)) != \(JSONValue.jsNumber(w))"
        case let (.array(g), .array(w)):
            if g.count != w.count { return "\(path): \(g.count) items != \(w.count)" }
            for i in 0 ..< g.count { if let d = mismatch(g[i], w[i], "\(path)[\(i)]") { return d } }
            return nil
        case let (.object(g), .object(w)):
            if Set(g.keys) != Set(w.keys) { return "\(path): keys \(g.keys.sorted()) != \(w.keys.sorted())" }
            for k in w.keys { if let d = mismatch(g[k]!, w[k]!, "\(path).\(k)") { return d } }
            return nil
        default:
            return got == want ? nil : "\(path): \(got.stringified().prefix(200)) != \(want.stringified().prefix(200))"
        }
    }

    private func check(_ got: JSONValue, _ want: JSONValue?, _ label: String) {
        if let d = mismatch(got, want ?? .null) { XCTFail("\(label): \(d)") }
    }

    private func bounds(_ v: JSONValue?) -> VectorBounds {
        VectorBounds(x: v!["x"]!.numberValue!, y: v!["y"]!.numberValue!, width: v!["width"]!.numberValue!, height: v!["height"]!.numberValue!)
    }

    private func digest(_ text: String) -> JSONValue {
        let hash = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        return .object(JSONObject([("length", .number(Double(text.utf16.count))), ("sha256", .string(hash))]))
    }

    private var v: JSONValue { Self.vectors }

    func testTiling() {
        for (i, e) in v["cells"]!.arrayValue!.enumerated() {
            let cells = vectorPatternCells(e["pattern"]!.objectValue!, bounds(e["box"]), bounds(e["area"]))
            check(.array(cells.map(\.json)), e["out"], "cells \(i)")
        }
        let tiny = vectorPatternCells(JSONObject([("type", "pattern"), ("symbolId", "s"), ("scale", 0.01)]), VectorBounds(x: -2, y: -2, width: 4, height: 4), VectorBounds(x: 0, y: 0, width: 1000, height: 1000))
        XCTAssertEqual(Double(tiny.count), v["limit"]!.numberValue!)
    }

    func testMotifSanitizeAndTransforms() throws {
        let motif = try v["shapes"]!["motif"]!.arrayValue!.map { try VectorNode(json: $0) }
        check(.array(try vectorPatternShapes(motif).map { .string($0.color) }), v["shapes"]!["out"], "shapes")
        for (i, e) in v["sanitize"]!.arrayValue!.enumerated() {
            check(sanitizeVectorPattern(e["input"]).map { .object($0) } ?? .null, e["out"], "sanitize \(i)")
        }
        for (i, e) in v["transforms"]!.arrayValue!.enumerated() {
            check(.object(transformVectorPattern(e["pattern"]!.objectValue!, VectorMatrix(json: e["matrix"])!)), e["out"], "transform \(i)")
        }
        let pattern: JSONValue = .object(JSONObject([("type", "pattern"), ("symbolId", "s"), ("x", 1), ("y", 2), ("angle", 15)]))
        check(mapVectorPaint(pattern) { Vec2($0.x * 3, $0.y + 1) } ?? .null, v["mapped"], "mapVectorPaint")
    }

    private func document() throws -> VectorDocument {
        func square(_ id: String, _ x: Double, _ size: Double, _ fill: JSONValue, _ stroke: String, _ width: Double) -> JSONValue {
            .object(JSONObject([
                ("id", .string(id)), ("type", "path"), ("subpaths", .array([rectSubpath(VectorBounds(x: x, y: x, width: size, height: size)).toJSON()])),
                ("fill", fill), ("stroke", .string(stroke)), ("strokeWidth", .number(width)),
            ]))
        }
        let fill: JSONValue = .object(JSONObject([("type", "pattern"), ("symbolId", "dot"), ("tile", "brick"), ("spacingX", 2), ("angle", 30)]))
        return try VectorDocument(json: .object(JSONObject([
            ("width", 40), ("height", 40),
            ("symbols", .array([.object(JSONObject([("id", "dot"), ("name", "Dot"), ("nodes", .array([square("d", -2, 4, "#ff0000", "#0000ff", 1)]))]))])),
            ("nodes", .array([square("r", 0, 10, fill, "#000000", 2)])),
        ])))
    }

    func testSvgRoundTripAndForeignPatterns() throws {
        let c = try VectorEditorController(document: try document())
        check(try transformVectorNode(c.getNode("r")!, VectorMatrix(0, 2, -2, 0, 5, 6)).fill ?? .null, v["movedFill"], "moved fill")
        let svg = try vectorDocumentToSvg(c.document)
        check(digest(svg), v["svg"], "exported SVG")
        check(stripVectorSymbolArt(try parseVectorSvg(svg)).toJSON(), v["roundTrip"], "round trip")
        let foreign = try parseVectorSvg(v["foreignSvg"]!.stringValue!)
        check(stripVectorSymbolArt(foreign).toJSON(), v["foreign"], "foreign pattern")
        // The imported pattern carries its symbol's art.
        XCTAssertEqual(foreign.nodes[0].fill?["art"]?.arrayValue?.count, 1)
    }

    func testLottieUsesTheMotifsFirstColour() throws {
        let c = try VectorEditorController(document: try document())
        let out = try vectorDocumentToLottie(c.document)
        check(.array(out.notes.map { .string($0) }), v["lottie"]!["notes"], "notes")
        check(digest(JSONValue.object(out.lottie).stringified()), v["lottie"]!["layers"], "lottie")
    }

    /// Make Pattern with `fill` is one undo step; Expand Pattern keeps the strokes on top.
    func testUndoAndExpand() throws {
        let c = try VectorEditorController(document: try document())
        let host = try CommandRegistryHarness(c)
        let made = try host.run("vector.makePattern", ["ids": ["r"], "name": "Big"])
        XCTAssertEqual(made?["filled"], .array([]))
        XCTAssertNil(c.getNode("r"))
        XCTAssertTrue(c.undo())
        XCTAssertNotNil(c.getNode("r"))
        let expanded = try host.run("vector.expandPattern", ["id": "r"])
        let group = try XCTUnwrap(c.getNode(expanded!["groupId"]!.stringValue!))
        XCTAssertEqual(group.children.count, 2)
        XCTAssertEqual(group.children[0]["mask"], .object(JSONObject([("type", "clip")])))
        XCTAssertEqual(group.children[1].fill, .null)
        XCTAssertEqual(Double(group.children[0].children.count - 1), expanded!["instances"]!.numberValue!)
        XCTAssertTrue(c.undo())
        XCTAssertTrue(isVectorPattern(c.getNode("r")!.fill))
        c.select(["r"])
        _ = try c.updateNode("r", ["fill": "#000000"])
        XCTAssertThrowsError(try host.run("vector.expandPattern", ["id": "r"])) { error in
            XCTAssertTrue("\(error)".contains("has no pattern fill"), "\(error)")
        }
        // Making a pattern and filling a shape with it undoes as one step.
        let added = try host.run("vector.addShape", ["kind": "rect", "x": 0, "y": 0, "width": 20, "height": 20])
        let target = added!["id"]!.stringValue!
        let symbols = c.getSymbols().count
        let filled = try host.run("vector.makePattern", ["ids": ["r"], "fill": .array([.string(target)])])
        XCTAssertEqual(filled?["filled"], .array([.string(target)]))
        XCTAssertTrue(isVectorPattern(c.getNode(target)!.fill))
        XCTAssertTrue(c.undo())
        XCTAssertNotNil(c.getNode("r"))
        XCTAssertEqual(c.getSymbols().count, symbols)
        XCTAssertFalse(isVectorPattern(c.getNode(target)!.fill))
    }
}

/// Runs vector commands' Swift runs (failures thrown as their message).
private struct CommandRegistryHarness {
    let runs = vectorCommandRuns()
    let controller: VectorEditorController

    init(_ c: VectorEditorController) throws { controller = c }

    func run(_ id: String, _ params: JSONObject) throws -> JSONValue? { try runs[id]!(controller, params) }
}
