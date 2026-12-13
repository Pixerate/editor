import XCTest
@testable import PixeratePaint
import PixerateCore
import PixerateRaster

/// Paper regions (`paint-paper-regions.test.ts`): normalizing, masks, blends, the wet simulation and the editor.
final class PaperRegionsTests: XCTestCase {
    private let W = 320.0
    private let H = 240.0

    private func editor(_ paper: String = "cold-pressed") throws -> (c: PaintEditorController, registry: ToolRegistry) {
        let c = try PaintEditorController(width: W, height: H, paperPreset: paper)
        let r = ToolRegistry(validateArguments: true)
        _ = try r.register(createPaintEditorToolProvider(c))
        return (c, r)
    }

    private func call(_ r: ToolRegistry, _ name: String, _ args: JSONObject = [:]) async -> (error: String?, data: JSONObject) {
        let res = await r.callTool(name, args)
        return (res.isError ? res.text ?? "" : nil, res.structuredContent ?? [:])
    }

    /// The share of a 1500 × 1500 area a region covers (mask > 0.5).
    private func share(_ region: PaperRegion) -> Double {
        var n = 0, k = 0
        for y in stride(from: 0, to: 1500, by: 5) {
            for x in stride(from: 0, to: 1500, by: 5) {
                k += 1
                if paperRegionMask(region, Double(x) + 0.5, Double(y) + 0.5) > 0.5 { n += 1 }
            }
        }
        return Double(n) / Double(k)
    }

    func testNormalizesClampsDropsAndKeepsAtMostFour() {
        XCTAssertNil(normalizePaperRegion(["pattern": "patches"]))
        let r = normalizePaperRegion(["absorption": 3, "scale": 1, "angle": 270, "pattern": "nope"])
        XCTAssertEqual(r, PaperRegion(pattern: "patches", seed: 1, scale: 8, coverage: 0.4, softness: 0.25, angle: 90, absorption: 1))
        XCTAssertEqual(JSONValue.object(r!.json).stringified(), #"{"pattern":"patches","seed":1,"scale":8,"coverage":0.4,"softness":0.25,"angle":90,"absorption":1}"#)
        XCTAssertEqual(normalizePaperRegion(["color": "#ABCDEF"])?.color, "#abcdef")
        let many: [JSONValue] = [.object([:])] + (0..<6).map { .object(["seed": .number(Double($0)), "depth": 0.1]) }
        XCTAssertEqual(normalizePaperRegions(.array(many)).count, MAX_PAPER_REGIONS)
    }

    func testMasksAreDeterministicInRangeAndCoverAboutTheShareAskedFor() {
        for pattern in PAPER_REGION_PATTERNS {
            var r = PaperRegion(pattern: pattern, seed: 4, scale: pattern == "speckle" ? 40 : 50, coverage: 0.5, softness: 0.2, angle: 30, absorption: 0)
            XCTAssertEqual(paperRegionMask(r, 123.5, 45.5), paperRegionMask(r, 123.5, 45.5))
            for (x, y) in [(0.0, 0.0), (17, 300), (599, 12)] {
                let m = paperRegionMask(r, x, y)
                XCTAssert(m >= 0 && m <= 1)
                XCTAssertEqual(m, (m * 65536).rounded() / 65536, "quantized")
            }
            if pattern != "speckle" {
                r.coverage = 0.2
                XCTAssert(share(r) > 0.08 && share(r) < 0.35, "\(pattern) 0.2: \(share(r))")
                r.coverage = 0.7
                XCTAssert(share(r) > 0.55 && share(r) < 0.85, "\(pattern) 0.7: \(share(r))")
            } else {
                XCTAssert(share(r) > 0.03 && share(r) < 0.4, "speckle: \(share(r))")
            }
        }
        XCTAssertEqual(share(PaperRegion(scale: 90, coverage: 0, softness: 0, depth: 0)), 0)
        XCTAssertEqual(share(PaperRegion(scale: 90, coverage: 1, softness: 0, depth: 0)), 1)
    }

    func testBlendsRegionsInOrderAndMovesThemWithTheOffset() {
        func full(_ f: (inout PaperRegion) -> Void) -> PaperRegion {
            var r = PaperRegion(pattern: "patches", seed: 1, scale: 64, coverage: 1, softness: 0, angle: 0)
            f(&r)
            return r
        }
        var paper = DEFAULT_PAPER
        paper.absorption = 0.7
        paper.permeability = 0.5
        paper.roughness = 0.6
        paper.depth = 0.5
        paper.color = "#ffffff"
        paper.regions = [full { $0.absorption = 0; $0.depth = 0.1 }, full { $0.absorption = 0.2; $0.color = "#000000" }]
        let f = PaperRegionField(paper)
        let v = f.at(10, 10)
        XCTAssertEqual(v.absorption, 0.2)
        XCTAssertEqual(v.permeability, 0.5)
        XCTAssertEqual(v.roughness, 0.6)
        XCTAssertEqual(v.depth, 0.1)
        XCTAssertEqual(v.color, [0, 0, 0])
        let w = f.wet(10, 10)
        XCTAssertEqual([w.absorption, w.permeability, w.roughness], [0.2, 0.5, 0.6])
        XCTAssertEqual(f.depth(10, 10), 0.1)
        let r = full { $0.coverage = 0.5; $0.scale = 50; $0.absorption = 0 }
        paper.regions = [r]
        let still = PaperRegionField(paper)
        paper.offset = LayerOffset(x: 30, y: 20)
        let moved = PaperRegionField(paper)
        XCTAssertEqual(moved.masks(130.5, 70.5), still.masks(100.5, 50.5))
    }

    func testWetSimulationGetsPerCellPropertiesOnlyWhenARegionChangesOne() {
        XCTAssertNil(wetPaperInput(normalizePaper(["preset": "cold-pressed"])).propertiesAt)
        XCTAssertNil(wetPaperInput(normalizePaper(["preset": "cold-pressed", "regions": [["depth": 0.1]]])).propertiesAt)
        let smooth = wetPaperInput(normalizePaper(["preset": "smooth", "regions": [["coverage": 1, "roughness": 1, "absorption": 0]]]))
        let v = try? XCTUnwrap(smooth.propertiesAt)?(5, 5)
        XCTAssertEqual(v.map { [$0.absorption, $0.permeability, $0.roughness] }, [0, 0.2, 0])
    }

    func testThePaperSoaksUpNoWaterWhereARegionAbsorbsNothing() throws {
        let paper = normalizePaper(["preset": "cold-pressed"])
        var input = wetPaperInput(paper)
        input.propertiesAt = { x, _ in
            WetPaper(absorption: x < 160 ? 0 : paper.absorption, permeability: paper.permeability, roughness: paper.roughness)
        }
        let w = try WetWorld(width: 320, height: 120, paper: input)
        try w.ensureLane("a")
        let cov = [Float](repeating: 1, count: 40 * 40)
        try w.paint("a", RasterRect(x: 60, y: 40, width: 40, height: 40), cov, water: 0.5, pigment: nil)
        try w.paint("a", RasterRect(x: 220, y: 40, width: 40, height: 40), cov, water: 0.5, pigment: nil)
        w.step(40)
        // Water held in the paper (P_SW of the current set) at the centre of each patch, tile 0 of lane 0.
        let slot = try XCTUnwrap(w.snapshot().slots.first { $0.key == 0 })
        func soaked(_ x: Int, _ y: Int) -> Float { slot.planes[P_SW * WET_PLANE + (y + 1) * SLOT_SIDE + x + 1] }
        XCTAssertGreaterThan(w.waterAt("a", 80, 60), 0.1)
        // Averaged over the middle of each patch: one pixel's soak depends on the grain there.
        func mean(_ cx: Int, _ cy: Int) -> Float {
            var sum: Float = 0
            for dy in -6...6 { for dx in -6...6 { sum += soaked(cx + dx, cy + dy) } }
            return sum / 169
        }
        XCTAssertEqual(mean(80, 60), 0)
        XCTAssertGreaterThan(mean(240, 60), 0.005)
    }

    private let wax: JSONObject = ["pattern": "patches", "seed": 3, "scale": 60, "coverage": 0.5, "softness": 0.1, "absorption": 0, "roughness": 0.05, "color": "#fbf6e4"]

    func testSetGetAndSamplePaperRegionsAndOneUndoRemovesThem() async throws {
        let (c, r) = try editor()
        let set = await call(r, "set_paper", ["regions": [.object(wax)]])
        XCTAssertNil(set.error)
        XCTAssertEqual(
            set.data["regions"]?.stringified(),
            ##"[{"pattern":"patches","seed":3,"scale":60,"coverage":0.5,"softness":0.1,"angle":0,"absorption":0,"roughness":0.05,"color":"#fbf6e4"}]"##
        )
        let got = await call(r, "get_paper").data
        XCTAssertEqual(got["regions"]?.arrayValue?.count, 1)
        var inside: JSONObject?, outside: JSONObject?
        outer: for y in stride(from: 5, to: Int(H), by: 10) {
            for x in stride(from: 5, to: Int(W), by: 10) {
                if inside != nil && outside != nil { break outer }
                let s = await call(r, "sample_paper", ["x": .number(Double(x)), "y": .number(Double(y))]).data
                let cov = s["regions"]?.arrayValue?.first?.objectValue?["coverage"]?.numberValue
                if cov == 1 && inside == nil { inside = s }
                if cov == 0 && outside == nil { outside = s }
            }
        }
        let i = try XCTUnwrap(inside), o = try XCTUnwrap(outside)
        XCTAssertEqual(i["absorption"], 0)
        XCTAssertEqual(i["roughness"], 0.05)
        XCTAssertEqual(i["permeability"], 0.5)
        XCTAssertEqual(i["color"], "#fbf6e4")
        XCTAssertEqual(o["absorption"], 0.7)
        XCTAssertEqual(o["roughness"], 0.6)
        XCTAssertEqual(o["color"], "#f7f3ea")
        _ = c.undo()
        XCTAssertNil(c.doc.paper.regions)
    }

    func testRefusesWrongRegionsBeforeChangingAnything() async throws {
        let (c, r) = try editor()
        let none = await call(r, "set_paper", ["regions": [["pattern": "patches"]]]).error
        XCTAssertEqual(none, "Region 0 changes nothing: give it absorption, permeability, roughness, depth (each 0..1) or a color #rrggbb.")
        let five = await call(r, "set_paper", ["regions": .array(Array(repeating: .object(["depth": 0]), count: 5))]).error
        XCTAssertTrue(five?.contains("regions") == true, five ?? "")
        let big = await call(r, "set_paper", ["regions": [["absorption": 2]]]).error
        XCTAssertTrue(big?.contains("absorption") == true, big ?? "")
        let off = await call(r, "sample_paper", ["x": .number(W), "y": 0]).error
        XCTAssertEqual(off, "(320, 0) is off the canvas; use 0 ≤ x < 320 and 0 ≤ y < 240.")
        XCTAssertThrowsError(try c.setPaper(["regions": .array(Array(repeating: .object(["depth": 0]), count: 5))])) { e in
            XCTAssertEqual("\(e)", "A paper holds at most 4 regions; got 5. Merge regions that set the same values.")
        }
        XCTAssertNil(c.doc.paper.regions)
        XCTAssertNil(c.undo())
    }

    func testKeepsRegionsThroughASaveDropsThemWithANewPresetAndEmptyRemovesThem() async throws {
        let (c, r) = try editor()
        _ = await call(r, "set_paper", ["regions": [.object(wax)]])
        let (copy, _) = try editor()
        _ = try copy.loadJSON(.object(c.toJSON()))
        XCTAssertEqual(copy.doc.paper.regions, c.doc.paper.regions)
        _ = await call(r, "set_paper", ["color": "#eeeeee"])
        XCTAssertEqual(c.doc.paper.regions?.count, 1)
        _ = await call(r, "set_paper", ["preset": "hot-pressed"])
        XCTAssertNil(c.doc.paper.regions)
        _ = await call(r, "set_paper", ["preset": "rough-watercolor", "regions": [.object(wax)]])
        XCTAssertEqual(c.doc.paper.regions?.count, 1)
        _ = await call(r, "set_paper", ["regions": []])
        XCTAssertNil(c.doc.paper.regions)
    }

    func testMovesRegionsWithThePaintWhenTheCanvasGrows() async throws {
        let (c, r) = try editor()
        _ = await call(r, "set_paper", ["regions": [.object(wax)]])
        let before = await call(r, "sample_paper", ["x": 100, "y": 80]).data
        _ = try c.extendCanvas(left: 40, top: 30, right: nil, bottom: nil)
        let after = await call(r, "sample_paper", ["x": 140, "y": 110]).data
        XCTAssertEqual(after["regions"], before["regions"])
    }

    func testAFillWithGrainCatchesLessWhereARegionMakesTheGrainShallow() throws {
        let (c, _) = try editor("rough-watercolor")
        _ = try c.setPaper(["depth": 1, "regions": [["pattern": "bands", "angle": 90, "scale": 40, "coverage": 0.5, "softness": 0, "depth": 0]]])
        let field = PaperRegionField(c.doc.paper)
        _ = try c.fillLayer(color: "#000000", grain: 1, pressure: 0.2)
        let px = c.compositePixels()
        var inSum = 0.0, inN = 0.0, outSum = 0.0, outN = 0.0
        for y in stride(from: 0, to: Int(H), by: 2) {
            for x in stride(from: 0, to: Int(W), by: 2) {
                let m = field.masks(Double(x) + 0.5, Double(y) + 0.5)[0]
                let dark = 255 - Double(px.data[(y * px.width + x) * 4])
                if m == 1 {
                    inSum += dark
                    inN += 1
                } else if m == 0 {
                    outSum += dark
                    outN += 1
                }
            }
        }
        XCTAssertGreaterThan(inN, 50)
        XCTAssertGreaterThan(outN, 50)
        XCTAssertGreaterThan(inSum / inN, outSum / outN + 20)
    }
}
