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
            ("wax-glaze", 90, 2756, 210, 3488, 161590, 1838700),
            ("wax-glaze", 270, 2756, 274, 3455, 161567, 1851872),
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
}
