import Foundation
import PixerateContracts
import PixerateCore
import XCTest
@testable import PixeratePaint

/// The brush editor as data (`brushEditorSections`, `brushEditorScope`, `setBrushEditorValue`)
/// against the brushes contracts: every fixture the TypeScript core recorded comes out the same,
/// keys in the same order.
final class BrushEditorSectionsTests: XCTestCase {
    private func preset(_ id: String) throws -> Brush {
        try XCTUnwrap(BRUSH_PRESETS.first { $0["id"]?.stringValue == id }, "no preset \(id)")
    }

    private func profile(_ id: String) throws -> BrushHostProfile {
        try XCTUnwrap(BRUSH_HOST_PROFILES.first { $0.id == id }, "no host \(id)")
    }

    /// Where two JSON values first differ, as a path and both sides.
    private func firstDifference(_ a: JSONValue?, _ b: JSONValue?, _ at: String = "") -> String? {
        if a == b { return nil }
        switch (a, b) {
        case let (.object(x)?, .object(y)?):
            if x.keys != y.keys { return "\(at): keys \(x.keys) != \(y.keys)" }
            for k in x.keys { if let d = firstDifference(x[k], y[k], "\(at).\(k)") { return d } }
        case let (.array(x)?, .array(y)?):
            if x.count != y.count { return "\(at): \(x.count) items != \(y.count): \(JSONValue.array(x).stringified()) vs \(JSONValue.array(y).stringified())" }
            for (i, (p, q)) in zip(x, y).enumerated() { if let d = firstDifference(p, q, "\(at)[\(i)]") { return d } }
        default: break
        }
        return "\(at): \(a?.stringified() ?? "undefined") != \(b?.stringified() ?? "undefined")"
    }

    func testSectionsAndScopeMatchTheContracts() throws {
        let fixtures = try XCTUnwrap(JSONValue.parse(ConformanceContracts.data("domains/brushes/editor-sections.json")).arrayValue)
        XCTAssertGreaterThan(fixtures.count, 0)
        var failures: [String] = []
        for f in fixtures {
            let id = f["brush"]?.stringValue ?? "", host = f["host"]?.stringValue ?? ""
            let brush = try preset(id), p = try profile(host)
            let sections = JSONValue.array(brushEditorSections(brush, p).map { .object($0.json) })
            if let d = firstDifference(sections, f["sections"]) { failures.append("\(id) on \(host) sections\(d)") }
            if let d = firstDifference(.object(brushEditorScope(brush, p).json), f["scope"]) { failures.append("\(id) on \(host) scope\(d)") }
        }
        XCTAssert(failures.isEmpty, "\(failures.count) of \(fixtures.count * 2) differ:\n" + failures.prefix(40).joined(separator: "\n"))
    }

    func testEditsMatchTheContracts() throws {
        let fixtures = try XCTUnwrap(JSONValue.parse(ConformanceContracts.data("domains/brushes/editor-edits.json")).arrayValue)
        XCTAssertGreaterThan(fixtures.count, 0)
        var failures: [String] = []
        for f in fixtures {
            let id = f["brush"]?.stringValue ?? "", path = f["path"]?.stringValue ?? ""
            let r = setBrushEditorValue(try preset(id), path, f["value"])
            let label = "\(id) \(path) = \(f["value"]?.stringified() ?? "undefined")"
            if let d = firstDifference(.object(r.brush), f["result"]) { failures.append("\(label): result\(d)") }
            if let d = firstDifference(.array(r.problems.map { .string($0) }), f["problems"]) { failures.append("\(label): problems\(d)") }
        }
        XCTAssert(failures.isEmpty, "\(failures.count) of \(fixtures.count) edits differ:\n" + failures.prefix(12).joined(separator: "\n"))
    }

    func testImageSourcesMatchTheContracts() throws {
        let fixtures = try XCTUnwrap(JSONValue.parse(ConformanceContracts.data("domains/brushes/editor-sources.json")).arrayValue)
        XCTAssertGreaterThan(fixtures.count, 0)
        var failures: [String] = []
        for f in fixtures {
            let id = f["brush"]?.stringValue ?? "", ref = f["ref"]?.stringValue ?? "", role = f["as"]?.stringValue ?? ""
            let r = withBrushSource(try preset(id), ref, as: role)
            if let d = firstDifference(.object(r.brush), f["result"]) { failures.append("\(id) as \(role): result\(d)") }
            if let d = firstDifference(.array(r.problems.map { .string($0) }), f["problems"]) { failures.append("\(id) as \(role): problems\(d)") }
        }
        XCTAssert(failures.isEmpty, "\(failures.count) of \(fixtures.count) differ:\n" + failures.joined(separator: "\n"))
    }

    func testControlsSwitchOnTheirKind() throws {
        let sections = brushEditorSections(try preset("ink-pen"))
        let size = try XCTUnwrap(sections.flatMap(\.controls).first { $0.path == "tip.size" })
        XCTAssertEqual(size.kind, "slider")
        guard case let .slider(min, max, _, value) = size.input else { return XCTFail("tip.size is not a slider") }
        XCTAssertEqual(min, 1)
        XCTAssertEqual(max, 400)
        XCTAssertEqual(size.value, .number(value))
        let sourced = brushEditorSections(try preset("sticker-stars"), sources: [(id: "leaf-photo", name: "Leaf photo")])
        let stamps = try XCTUnwrap(sourced.flatMap(\.controls).first { $0.kind == "stamps" })
        guard case let .stamps(_, _, options) = stamps.input else { return XCTFail("no stamps") }
        // Sticker marks lay the editor's stamps only; image sources are offered to other stamp tips.
        XCTAssertFalse(options.contains { $0.value == "source:leaf-photo" })
    }

    func testSetBrushSpecKeepsTheActiveIdAndReportsProblems() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        let active = c.brush.id
        var spec = try preset("ink-pen")
        spec["id"] = "something-else"
        spec["tip"] = ["shape": "round", "size": 100_000]
        let r = try c.setBrushSpec(spec)
        XCTAssertEqual(r.spec["id"]?.stringValue, active)
        XCTAssertEqual(r.brush.id, active)
        XCTAssertEqual(c.getBrushSpec()?["name"], spec["name"])
        XCTAssertEqual(r.brush.tip.size, MAX_BRUSH_SIZE)
        XCTAssertFalse(r.problems.isEmpty, "the size is clamped")
        XCTAssertEqual(r.spec, c.getBrushSpec())
    }

    func testSetBrushSpecRefusesWhatItCannotUse() throws {
        let c = try PaintEditorController(width: 32, height: 32)
        let before = c.getBrushSpec()
        var nameless = try preset("ink-pen")
        nameless["name"] = ""
        XCTAssertThrowsError(try c.setBrushSpec(nameless)) { e in
            XCTAssertTrue(e is PaintEditorError)
            XCTAssertTrue("\(e)".contains("needs a name"), "\(e)")
        }
        var badGradient = try preset("ink-pen")
        badGradient["colour"] = ["default": ["type": "gradient", "stops": "not stops"]]
        XCTAssertThrowsError(try c.setBrushSpec(badGradient)) { e in XCTAssertTrue(e is PaintEditorError, "\(e)") }
        XCTAssertEqual(c.getBrushSpec(), before, "nothing changed")
    }
}
