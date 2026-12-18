import XCTest
@testable import PixerateColor

final class PixerateColorTests: XCTestCase {
    func testParseAndFormatRoundTrips() {
        let purple = parseColor("#6a0dad")
        XCTAssertNotNil(purple)
        XCTAssertEqual(formatHex(purple!), "#6a0dad")

        let rgb = parseColor("rgb(29, 78, 216)")
        XCTAssertNotNil(rgb)
        XCTAssertEqual(formatHex(rgb!), "#1d4ed8")

        let oklch = parseColor("oklch(62% 0.19 250)")
        XCTAssertNotNil(oklch)
        XCTAssertNil(parseColor("not-a-color"))
    }

    func testPerceptualNamingMatchesStudioAndCss() {
        let studio = nameColor("#6a0dad", dictionary: .studio)
        XCTAssertNotNil(studio)
        XCTAssertEqual(studio?.name, "Royal Violet")
        XCTAssertEqual(studio?.deltaE, 0)

        let css = nameColor("#6495ed", dictionary: .css)
        XCTAssertEqual(css?.baseName, "cornflowerblue")
        XCTAssertEqual(css?.deltaE, 0)

        let unqual = nameColor("#00ff44", qualifiers: false)
        XCTAssertEqual(unqual?.name, unqual?.baseName)

        // Matches the TS core: no qualifier stacked on a CSS name that has one.
        XCTAssertEqual(nameColor("#002200", dictionary: .css)?.name, "darkslategray")
        XCTAssertEqual(nameColor("#330000", dictionary: .css)?.name, "Dark maroon")
    }

    func testSuggestColorsBalancesAndSeparates() {
        let res = suggestColors("#6a0dad", count: 4, paletteCount: 2)
        XCTAssertNotNil(res)
        XCTAssertEqual(res?.swatches.count, 4)
        XCTAssertEqual(res?.palettes.count, 2)

        let baseRgb = parseColor(res!.baseHex)!
        for sw in res!.swatches {
            let swRgb = parseColor(sw.hex)!
            XCTAssertGreaterThan(deltaEOK(baseRgb, swRgb), 0.03)
            XCTAssertFalse(sw.name.isEmpty)
        }

        // Near-achromatic inputs still produce 4 distinct chromatic companions
        let dark = suggestColors("#000000", count: 4)
        XCTAssertEqual(Set(dark?.swatches.map(\.hex) ?? []).count, 4)
    }

    func testColorPickerPreservesAchromaticHue() {
        let initial = ColorPickerState.fromColor("#1d4ed8")!
        let black = ColorPickerState.fromColor("#000000", previous: initial)!
        XCTAssertEqual(black.h, initial.h, accuracy: 0.01)
        XCTAssertEqual(black.s, initial.s, accuracy: 0.01)
        XCTAssertEqual(black.v, 0.0, accuracy: 0.001)
    }

    func testFitAndSampleLineGradient() {
        let sampled = sampleGradientFromLine(
            start: ColorSamplePoint(x: 0, y: 0),
            end: ColorSamplePoint(x: 100, y: 0),
            sampleCount: 16
        ) { pt in
            let t = pt.x / 100.0
            return RgbaColor(r: 0.1 + 0.8 * t, g: 0.3, b: 0.9 - 0.8 * t, a: 1)
        }
        XCTAssertNotNil(sampled)
        XCTAssertGreaterThanOrEqual(sampled?.stops.count ?? 0, 2)
        XCTAssertEqual(sampled?.stops.first?.offset, 0)
        XCTAssertEqual(sampled?.stops.last?.offset, 1)
    }
}
