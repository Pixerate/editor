import Foundation
import PixerateCore
import PixerateRaster
import XCTest
@testable import PixeratePaint

/// Molten encaustic wax runs out of its stroke (`meltWax` in `wax.ts`), with the TypeScript engine's numbers.
final class PaintEncausticRunTests: XCTestCase {
    private let w = 200
    private let h = 120
    private var all: RasterRect { RasterRect(x: 0, y: 0, width: w, height: h) }

    /// One straight vertical stroke of a wax preset at x = 100, on a canvas tilted 60° when `tilt` is given.
    private func waxLine(_ brushId: String, tilt direction: Double? = nil) throws -> PaintEditorController {
        let c = try PaintEditorController(width: Double(w), height: Double(h), paperPreset: "smooth")
        _ = try c.paintStroke(PaintStrokeInit(color: "#c2410c", brushId: brushId, seed: 3), points: (0..<12).map { PenPoint(x: 100, y: 30 + Double($0) * 5, pressure: 1) })
        if let direction { _ = try c.setCanvasTilt(angle: 60, direction: direction) }
        return c
    }

    /// Heats the middle of the canvas and keeps it hot for a while. Returns the `paint_heat` result's melted layer.
    @discardableResult
    private func heatLong(_ c: PaintEditorController) throws -> JSONValue? {
        let first = try c.paintHeat(points: [Point2(x: 100, y: 57)], radius: 60)
        for _ in 0..<3 { _ = try c.advanceHeat(steps: 10) }
        return first["melted"]?.arrayValue?.first
    }

    private func thick(_ c: PaintEditorController) throws -> ThickChannels { try XCTUnwrap(c.doc.thick?.get(XCTUnwrap(c.doc.activeLayerId))) }
    private func waxPixels(_ c: PaintEditorController) throws -> [Int] {
        let d = readRegion(try XCTUnwrap(thick(c).wax), all)
        return (0..<(w * h)).filter { d[$0 * 4] > 0 }
    }
    private func volume(_ c: PaintEditorController) throws -> Int { readRegion(try thick(c).height, all).reduce(0) { $0 + Int($1) } }
    private func colorSum(_ c: PaintEditorController) throws -> Int {
        let layer = try XCTUnwrap(findLayer(c.doc.layers, XCTUnwrap(c.doc.activeLayerId))?.layer)
        return readRegion(layer.pixelSurface, all).reduce(0) { $0 + Int($1) }
    }
    private func centreX(_ c: PaintEditorController) throws -> Double {
        let d = readRegion(try thick(c).height, all)
        var s = 0.0, m = 0.0
        for p in 0..<(w * h) {
            s += Double(d[p]) * Double(p % w)
            m += Double(d[p])
        }
        return s / m
    }

    func testRunsPastItsStrokeAsNewWaxMatchingTypeScript() throws {
        // (preset, tilt direction, wax pixels before, ran on paint_heat, wax pixels after, height sum after, colour sum after), from the TS engine.
        let expected: [(String, Double?, Int, Int, Int, Int, Int)] = [
            ("wax-glaze", nil, 2756, 171, 3361, 161523, 1799884),
            ("wax-glaze", 90, 2756, 22, 2869, 161571, 1824407),
            ("wax-glaze", 270, 2756, 35, 2853, 161597, 1813290),
            ("encaustic-wax", nil, 1954, 132, 2261, 298574, 1248682),
            ("beeswax-impasto", nil, 2336, 67, 2408, 414638, 1424652),
        ]
        for (id, tilt, n0, ran, n, v, col) in expected {
            let c = try waxLine(id, tilt: tilt)
            XCTAssertEqual(try waxPixels(c).count, n0, id)
            let melted = try heatLong(c)
            XCTAssertEqual(melted?["ran"]?.numberValue, Double(ran), "\(id) \(String(describing: tilt)) ran")
            XCTAssertEqual(try waxPixels(c).count, n, "\(id) \(String(describing: tilt)) wax pixels")
            XCTAssertEqual(try volume(c), v, "\(id) \(String(describing: tilt)) volume")
            XCTAssertEqual(try colorSum(c), col, "\(id) \(String(describing: tilt)) colour")
        }
    }

    func testCarriesColourHeightAndSettingsAndTheNewWaxReheats() throws {
        let c = try waxLine("encaustic-wax")
        let before = Set(try waxPixels(c))
        try heatLong(c)
        let ran = try waxPixels(c).filter { !before.contains($0) }
        XCTAssertGreaterThan(ran.count, 100)
        let wax = readRegion(try XCTUnwrap(thick(c).wax), all)
        let bytes = waxBytes(EncausticSettings(melt: 0.4, flow: 0.6, blend: 0.5))
        for p in ran {
            XCTAssertEqual([Double(wax[p * 4 + 1]), Double(wax[p * 4 + 2]), Double(wax[p * 4 + 3])], [bytes.0, bytes.1, bytes.2])
        }
        _ = try c.clearHeat()
        let reheated = try c.paintHeat(points: [Point2(x: 100, y: 57)], radius: 60)
        XCTAssertGreaterThan(reheated["melted"]?.arrayValue?.first?["pixels"]?.numberValue ?? 0, Double(before.count))
    }

    func testKeepsItsVolumeAndRunsFurtherWhenRunnier() throws {
        func ran(_ id: String) throws -> Int {
            let c = try waxLine(id)
            let n0 = try waxPixels(c).count
            let v0 = try volume(c)
            try heatLong(c)
            let n = try waxPixels(c).count
            XCTAssertLessThan(abs(try volume(c) - v0), n / 2, id)
            return n - n0
        }
        let glaze = try ran("wax-glaze")
        let wax = try ran("encaustic-wax")
        let beeswax = try ran("beeswax-impasto")
        XCTAssertGreaterThan(Double(glaze), Double(wax) * 1.5)
        XCTAssertGreaterThan(wax, beeswax * 2)
        XCTAssertGreaterThan(beeswax, 0)
        XCTAssertLessThan(waxRunFloor(JS.round(0.9 * 255)), waxRunFloor(JS.round(0.6 * 255)))
    }

    func testRunsDownhillOnATiltedCanvas() throws {
        let flat = try waxLine("wax-glaze")
        let left = try waxLine("wax-glaze", tilt: 90)
        let right = try waxLine("wax-glaze", tilt: 270)
        XCTAssertLessThan(try XCTUnwrap(waxTilt(WetTilt(angle: 60, direction: 90))).x, -0.8)
        for c in [flat, left, right] { try heatLong(c) }
        XCTAssertLessThan(try centreX(left), try centreX(flat) - 1)
        XCTAssertGreaterThan(try centreX(right), try centreX(flat) + 1)
    }

    func testStopsWhenItCools() throws {
        let c = try waxLine("wax-glaze")
        XCTAssertGreaterThan(try heatLong(c)?["ran"]?.numberValue ?? 0, 0)
        _ = try c.clearHeat()
        let set = try thick(c)
        XCTAssertEqual(try c.advanceHeat(steps: 10)["melted"]?.arrayValue?.count, 0)
        XCTAssertEqual(try c.paintHeat(points: [Point2(x: 100, y: 57)], radius: 60, temperature: 0.2)["melted"]?.arrayValue?.count, 0)
        XCTAssertEqual(readRegion(try thick(c).height, all), readRegion(set.height, all))
        XCTAssertEqual(readRegion(try XCTUnwrap(thick(c).wax), all), readRegion(try XCTUnwrap(set.wax), all))
    }

    func testStopsSpreadingAtItsFloor() throws {
        let size = 56
        let field = createHeatField(size, size)
        for i in 0..<field.cells.count { field.cells[i] = 1 }
        field.max = 1
        let rect = RasterRect(x: 0, y: 0, width: size, height: size)
        var d4 = [UInt8](repeating: 0, count: size * size * 4)
        var d1 = [UInt8](repeating: 0, count: size * size)
        var w4 = [UInt8](repeating: 0, count: size * size * 4)
        let b = waxBytes(EncausticSettings(melt: 0.4, flow: 1, blend: 0.5))
        for y in 25..<31 {
            for x in 25..<31 {
                let p = y * size + x
                d4.replaceSubrange((p * 4)..<(p * 4 + 4), with: [200, 40, 40, 255])
                d1[p] = 60
                w4.replaceSubrange((p * 4)..<(p * 4 + 4), with: [255, UInt8(b.0), UInt8(b.1), UInt8(b.2)])
            }
        }
        var color = writeRegion(TiledSurface(channels: 4, tiles: OrderedMap()), rect, d4)
        var th = emptyThickChannels()
        th.height = writeRegion(th.height, rect, d1)
        th.wax = writeRegion(TiledSurface(channels: 4, tiles: OrderedMap()), rect, w4)
        func area() -> Int {
            let d = readRegion(th.wax!, rect)
            return stride(from: 0, to: size * size * 4, by: 4).filter { d[$0] > 0 }.count
        }
        func run(_ calls: Int) throws {
            for _ in 0..<calls {
                let m = try XCTUnwrap(meltWax(color, th, LayerOffset(x: 0, y: 0), field, passes: Double(MAX_WAX_PASSES)))
                color = m.color
                th = m.thick
            }
        }
        try run(25)
        let a1 = area()
        try run(15)
        XCTAssertEqual(area(), a1)
        XCTAssertGreaterThan(a1, 36)
        XCTAssertGreaterThan(Double(36 * 60) / Double(a1), waxRunFloor(255) / 2)
    }

    // MARK: Drips on a tilted canvas

    private let dw = 120
    private let dh = 200
    private var dall: RasterRect { RasterRect(x: 0, y: 0, width: dw, height: dh) }
    private let runny: JSONObject = ["encaustic": ["flow": 1], "impasto": ["thickness": 1]]

    /// A horizontal band of wax across the top of a 120 × 200 canvas, tilted upright to `direction` when given.
    private func waxBand(_ brushId: String = "encaustic-wax", brush: JSONObject? = nil, direction: Double? = 0) throws -> PaintEditorController {
        let c = try PaintEditorController(width: Double(dw), height: Double(dh), paperPreset: "smooth")
        _ = try c.paintStroke(PaintStrokeInit(color: "#c2410c", brushId: brushId, brush: brush, seed: 3), points: (0..<21).map { PenPoint(x: 10 + Double($0) * 5, y: 40, pressure: 1) })
        if let direction { _ = try c.setCanvasTilt(angle: 90, direction: direction) }
        return c
    }

    /// Keeps the band and the canvas below it hot for `calls` calls, as a painter holding a heat gun on it does.
    private func holdHeat(_ c: PaintEditorController, _ calls: Int, radius: Double = 100, y: Double = 100) throws {
        for _ in 0..<calls {
            _ = try c.paintHeat(points: [Point2(x: 10, y: y), Point2(x: 110, y: y)], radius: radius)
            _ = try c.advanceHeat(steps: 10)
        }
    }

    /// The lowest row with wax, the wax pixel count, the height sum and the colour sum.
    private func dripState(_ c: PaintEditorController) throws -> (lowest: Int, n: Int, v: Int, col: Int) {
        let wax = readRegion(try XCTUnwrap(thick(c).wax), dall)
        var lowest = 0, n = 0
        for p in 0..<(dw * dh) where wax[p * 4] > 0 {
            lowest = p / dw
            n += 1
        }
        let layer = try XCTUnwrap(findLayer(c.doc.layers, XCTUnwrap(c.doc.activeLayerId))?.layer)
        return (lowest, n, readRegion(try thick(c).height, dall).reduce(0) { $0 + Int($1) }, readRegion(layer.pixelSurface, dall).reduce(0) { $0 + Int($1) })
    }

    func testDripsMatchTypeScript() throws {
        // (direction, held heat calls, lowest wax row before, after, wax pixels, height sum, colour sum), from the TS engine.
        let expected: [(Double, Int, Int, Int, Int, Int, Int)] = [
            (0, 8, 52, 174, 6124, 578834, 3402765),
            (30, 6, 52, 128, 4316, 572503, 2473159),
        ]
        for (direction, calls, start, lowest, n, v, col) in expected {
            let c = try waxBand(brush: runny, direction: direction)
            XCTAssertEqual(try dripState(c).lowest, start)
            try holdHeat(c, calls)
            let s = try dripState(c)
            XCTAssertEqual(s.lowest, lowest, "direction \(direction) lowest")
            XCTAssertEqual(s.n, n, "direction \(direction) wax pixels")
            XCTAssertEqual(s.v, v, "direction \(direction) volume")
            XCTAssertEqual(s.col, col, "direction \(direction) colour")
        }
    }

    func testDripsAreOpaqueNarrowAndSeeded() throws {
        let c = try waxBand(brush: runny)
        let start = try dripState(c).lowest
        // The stroke's ends lie a little past the canvas edges: count the wax there too.
        let wide = RasterRect(x: -40, y: 0, width: dw + 80, height: dh)
        func volume() throws -> (v: Int, n: Int) {
            let wax = readRegion(try XCTUnwrap(thick(c).wax), wide)
            return (readRegion(try thick(c).height, wide).reduce(0) { $0 + Int($1) }, stride(from: 0, to: wax.count, by: 4).filter { wax[$0] > 0 }.count)
        }
        let v0 = try volume().v
        try holdHeat(c, 8)
        let wax = readRegion(try XCTUnwrap(thick(c).wax), dall)
        let height = readRegion(try thick(c).height, dall)
        let layer = try XCTUnwrap(findLayer(c.doc.layers, XCTUnwrap(c.doc.activeLayerId))?.layer)
        let color = readRegion(layer.pixelSurface, dall)
        // 40 px below the stroke: a few narrow runs of opaque orange wax, not a sheet.
        let row = start + 40
        var runs: [Int] = [], run = 0
        for x in 0..<dw {
            let p = row * dw + x
            if wax[p * 4] > 0 && Double(height[p]) >= WAX_COVER_HEIGHT {
                run += 1
                XCTAssertGreaterThan(color[p * 4 + 3], 200)
                XCTAssertGreaterThan(Int(color[p * 4]), Int(color[p * 4 + 2]) + 100)
            } else if run > 0 { runs.append(run); run = 0 }
        }
        XCTAssertEqual(runs.count, 3)
        for r in runs { XCTAssertLessThanOrEqual(r, 10) }
        // Opaque at least 60 px past the stroke.
        var opaque = 0
        for p in 0..<(dw * dh) where wax[p * 4] > 0 && Double(height[p]) >= WAX_COVER_HEIGHT && color[p * 4 + 3] > 200 { opaque = p / dw }
        XCTAssertGreaterThan(opaque, start + 60)
        // Volume is kept (to half a level a wax pixel). The lanes are fixed in the document by the tilt.
        let s = try volume()
        XCTAssertLessThan(abs(s.v - v0), s.n / 2)
        XCTAssertEqual(waxDripLane((0, 1), 37, 5), waxDripLane((0, 1), 37, 150))
        XCTAssertNil(waxDripLane((0, 0), 10, 10))
    }

    func testDripsRunFurtherTheRunnierTheWax() throws {
        func travel(_ id: String) throws -> Int {
            let c = try waxBand(id)
            let start = try dripState(c).lowest
            try holdHeat(c, 9)
            return try dripState(c).lowest - start
        }
        // From the TS engine: Wax glaze 104, Encaustic wax 72, Beeswax impasto 7.
        let glaze = try travel("wax-glaze")
        let wax = try travel("encaustic-wax")
        let beeswax = try travel("beeswax-impasto")
        XCTAssertEqual([glaze, wax, beeswax], [104, 72, 7])
        XCTAssertGreaterThan(waxDripBead(JS.round(0.3 * 255), 1, WaxDripLane(d: 0, stick: 1)), waxDripBead(255, 1, WaxDripLane(d: 0, stick: 1)) * 2)
    }

    func testDripsStopOnCoolCanvasAndGoOnWhenHeated() throws {
        let c = try waxBand(brush: runny)
        let start = try dripState(c).lowest
        try holdHeat(c, 10, radius: 40, y: 40)
        let set = try dripState(c).lowest
        XCTAssertGreaterThan(set, start + 5)
        XCTAssertLessThan(set, start + 40)
        try holdHeat(c, 3, radius: 40, y: 40)
        XCTAssertLessThanOrEqual(try dripState(c).lowest, set + 1)
        _ = try c.clearHeat()
        XCTAssertEqual(try c.advanceHeat(steps: 10)["melted"]?.arrayValue?.count, 0)
        try holdHeat(c, 6, radius: 60, y: 80)
        XCTAssertGreaterThan(try dripState(c).lowest, set + 20)
    }

    func testFlatCanvasSpreadsEvenlyWithoutDrips() throws {
        let c = try waxBand(brush: runny, direction: nil)
        let wax0 = readRegion(try XCTUnwrap(thick(c).wax), dall)
        let top0 = (0..<(dw * dh)).first { wax0[$0 * 4] > 0 }! / dw
        let start = try dripState(c).lowest
        try holdHeat(c, 6, radius: 100, y: 40)
        let wax1 = readRegion(try XCTUnwrap(thick(c).wax), dall)
        let top1 = (0..<(dw * dh)).first { wax1[$0 * 4] > 0 }! / dw
        let down = try dripState(c).lowest - start
        XCTAssertGreaterThan(down, 0)
        XCTAssertLessThan(down, 40)
        XCTAssertLessThanOrEqual(abs(down - (top0 - top1)), 3)
    }
}
