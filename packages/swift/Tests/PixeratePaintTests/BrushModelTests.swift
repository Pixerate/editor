import Foundation
import PixerateContracts
import PixerateCore
import XCTest
@testable import PixeratePaint

/// The brush model against the brushes contracts: every preset resolves to the engine brush the
/// TypeScript core resolves it to, and migrates back to itself.
final class BrushModelTests: XCTestCase {
    func testEveryPresetResolvesAsInTheContracts() throws {
        let resolved = try XCTUnwrap(JSONValue.parse(ConformanceContracts.data("domains/brushes/resolved.json")).arrayValue)
        XCTAssertEqual(resolved.count, BRUSH_PRESETS.count)
        for (spec, expected) in zip(BRUSH_PRESETS, resolved) {
            let id = spec["id"]?.stringValue ?? ""
            let brush = resolveBrush(spec)
            XCTAssertEqual(brush.engine, expected["engine"]?.stringValue, id)
            XCTAssertEqual(brush.category, expected["category"]?.stringValue, id)
            XCTAssertEqual(JSONValue.object(brush.json()), expected["brush"], id)
        }
    }

    func testEveryPresetNormalizesAndMigratesToItself() throws {
        for spec in BRUSH_PRESETS {
            let id = spec["id"]?.stringValue ?? ""
            var problems: [String] = []
            let normalized = try normalizeBrushSpec(.object(spec), &problems)
            XCTAssertEqual(problems, [], id)
            XCTAssertEqual(JSONValue.object(normalized), .object(spec), id)
            let migrated = migrateBrushV1(resolveBrush(spec))
            XCTAssertEqual(JSONValue.object(resolveBrush(migrated).json()), .object(resolveBrush(spec).json()), id)
        }
    }

    func testIridescenceIsDroppedFromAntimatterAndObjectMarks() throws {
        let film: JSONValue = .object(["thickness": .number(480), "ior": .number(1.65)])
        for (kind, why) in [("antimatter", "antimatter marks detonate paint, not film"), ("objects", "object marks are stickers, not film")] {
            var problems: [String] = []
            let brush = try normalizeBrushSpec(.object([
                "id": .string("film-\(kind)"), "name": .string("Film"), "kind": .string("mark"),
                "tip": .object(["shape": .string("round"), "size": .number(20)]),
                "marks": .object(["kind": .string(kind)]),
                "iridescence": film,
            ]), &problems)
            XCTAssertNil(brush["iridescence"], kind)
            XCTAssertTrue(problems.contains("iridescence dropped: \(why)."), "\(kind): \(problems)")
        }
        var problems: [String] = []
        let lacquer = try normalizeBrushSpec(.object([
            "id": .string("film-continuous"), "name": .string("Film"), "kind": .string("mark"),
            "tip": .object(["shape": .string("round"), "size": .number(20)]),
            "iridescence": film,
        ]), &problems)
        XCTAssertNotNil(lacquer["iridescence"])
    }

    func testChromicInksAreKeptOnDryMarksOnly() throws {
        func normalized(_ extra: JSONObject) throws -> (Brush, [String]) {
            var problems: [String] = []
            var raw: JSONObject = ["id": "ink", "name": "Ink", "kind": "mark", "tip": ["shape": "round", "size": 12]]
            for (k, v) in extra { raw[k] = v }
            return (try normalizeBrushSpec(.object(raw), &problems), problems)
        }
        let (both, bothProblems) = try normalized(["photochromic": ["uvColor": "#6D28D9"], "hydrochromic": ["wetColor": "#0284c7"]])
        XCTAssertEqual(both.path("photochromic.uvColor"), "#6d28d9")
        XCTAssertNil(both["hydrochromic"])
        XCTAssertTrue(bothProblems.contains("hydrochromic dropped: a brush lays one chromic ink; photochromic is kept."), "\(bothProblems)")
        let (wet, wetProblems) = try normalized(["behaviour": ["surface": "wet"], "hydrochromic": ["wetColor": "#0284c7"]])
        XCTAssertNil(wet["hydrochromic"])
        XCTAssertTrue(wetProblems.contains { $0.hasPrefix("hydrochromic dropped: hydrochromic ink is laid dry") }, "\(wetProblems)")
        let (bare, bareProblems) = try normalized(["photochromic": ["threshold": 0.4]])
        XCTAssertNil(bare["photochromic"])
        XCTAssertTrue(bareProblems.contains("photochromic dropped: it needs uvColor (#rrggbb), the colour the ink turns."), "\(bareProblems)")
        let resolved = resolveBrush(both)
        XCTAssertEqual(resolved.photochromic, PhotochromicSettings(uvColor: "#6d28d9", threshold: 0.3))
        XCTAssertEqual(resolved.family, "reactive")
        XCTAssertEqual(chromaTwinBrush(resolved).photochromic, nil)
    }

    func testPhosphorIsKeptOnDryMarksOnly() throws {
        func normalized(_ extra: JSONObject) throws -> (Brush, [String]) {
            var problems: [String] = []
            var raw: JSONObject = ["id": "glow", "name": "Glow", "kind": "mark", "tip": ["shape": "round", "size": 12]]
            for (k, v) in extra { raw[k] = v }
            return (try normalizeBrushSpec(.object(raw), &problems), problems)
        }
        let (dry, _) = try normalized(["phosphor": ["color": "#5CE1FF", "amount": 0.6]])
        XCTAssertEqual(dry.path("phosphor.color"), "#5ce1ff")
        let (wet, wetProblems) = try normalized(["behaviour": ["surface": "wet"], "phosphor": ["color": "#5ce1ff"]])
        XCTAssertNil(wet["phosphor"])
        XCTAssertTrue(wetProblems.contains { $0.hasPrefix("phosphor dropped: glow-in-the-dark paint is laid dry") }, "\(wetProblems)")
        let resolved = resolveBrush(dry)
        XCTAssertEqual(resolved.phosphor, PhosphorSettings(color: "#5ce1ff", amount: 0.6))
        XCTAssertEqual(resolved.family, "glow")
        let twin = phosphorTwinBrush(resolved)
        XCTAssertNil(twin.phosphor)
        XCTAssertEqual(twin.tip.opacity, resolved.tip.opacity * 0.6, accuracy: 1e-12)
        XCTAssertEqual(normalizePaintBrush(["phosphor": ["amount": 2]]).phosphor, PhosphorSettings(color: "#7dff9a", amount: 1))
    }

    func testMigrationsMatchTheContracts() throws {
        let list = try XCTUnwrap(JSONValue.parse(ConformanceContracts.data("domains/brushes/migrations.json")).arrayValue)
        for item in list {
            guard let v1 = item["input"]?.objectValue else { continue }
            let expected = item["output"]
            XCTAssertEqual(JSONValue.object(migrateBrushV1(normalizePaintBrush(v1))), expected, v1["id"]?.stringValue ?? "")
        }
    }

    func testFamiliesGroupingsAndThePaletteKnife() throws {
        for spec in BRUSH_PRESETS {
            let id = spec["id"]?.stringValue ?? ""
            let brush = resolveBrush(spec)
            XCTAssertEqual(paintBrushGroup(PAINT_GROUPINGS.byMedium, brush), brush.category, id)
            XCTAssertEqual(paintBrushGroup(PAINT_GROUPINGS.byFamily, brush), brush.family ?? "tools", id)
            if spec["kind"]?.stringValue == "tool" { XCTAssertNil(brush.family, id) }
        }
        XCTAssertEqual(PAINT_GROUPINGS.byFamily.map(\.id), PAINT_FAMILIES + ["tools"])
        XCTAssertEqual(Set(PAINT_GROUPINGS.byMedium.map(\.id)), Set(PAINT_BRUSH_CATEGORIES))

        let knife = try XCTUnwrap(BRUSH_PRESETS.first { $0["id"]?.stringValue == "palette-knife" })
        let r = resolveBrush(knife)
        XCTAssertEqual(r.engine, "impasto")
        XCTAssertEqual(r.impasto.tool, "knife")
        XCTAssertFalse(r.loadsColor)
        XCTAssertFalse(brushTakesPaint(r))
        XCTAssertEqual(resolveCategory(knife), "smudge")

        let base: Brush = ["id": "b", "name": "B", "kind": "mark", "medium": "paint", "tip": ["shape": "round"]]
        XCTAssertEqual(resolveFamily(base), "wet")
        var antimatter = base
        antimatter["marks"] = ["kind": "antimatter"]
        XCTAssertEqual(resolveFamily(antimatter), "volatile")
        var declared = base
        declared["family"] = "glow"
        XCTAssertEqual(resolveBrush(declared).family, "glow")
    }
}
