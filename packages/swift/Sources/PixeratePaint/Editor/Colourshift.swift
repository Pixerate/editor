import Foundation
import PixerateCore
import PixerateRaster

/**
 * Colourshift (#862, `paint-editor/colourshift.ts`): choosing thin-film iridescence by the colours
 * it shifts between. `solveColourshift` finds the film `thickness` and `ior` whose face-on and
 * grazing (60°) colours over a base come closest to a pair, on a fixed grid with deterministic
 * trigonometry, so it picks the same film as the TypeScript core.
 */

/// The angle of incidence the grazing colour is taken at, as its cosine (60°).
public let COLOURSHIFT_GRAZING_COS = 0.5
/// Distances (RGB, 0..441) up to this count as close.
public let COLOURSHIFT_CLOSE = 60.0

private let CS_BANDS: [Double] = [630, 532, 465]
private let CS_TWO_PI = 6.283185307179586

private func csHex(_ c: [Int]) -> String { "#" + c.map { String(format: "%02x", $0) }.joined() }

/// `#rrggbb` → bytes, or nil when it is not one.
public func parseHexColour(_ hex: String) -> [Int]? {
    let t = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    guard t.count == 7, t.hasPrefix("#") else { return nil }
    let digits = t.dropFirst()
    guard digits.allSatisfy({ $0.isHexDigit }), let n = Int(digits, radix: 16) else { return nil }
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/// The colour (sRGB bytes) a film of `thickness` nm and `ior` shows over `base` at incidence cosine `cosI`.
public func colourshiftColour(_ thickness: Double, _ ior: Double, _ base: [Int], _ cosI: Double) -> [Int] {
    let sin2T = (1 - cosI * cosI) / (ior * ior)
    let cosT = (Swift.max(0, 1 - sin2T)).squareRoot()
    let opd = 2 * ior * thickness * cosT
    return (0 ..< 3).map { c in
        let fc = 0.5 - 0.5 * dsincos((CS_TWO_PI * opd) / CS_BANDS[c]).1
        let a = SRGB_TO_LINEAR[base[c]]
        return linearToSrgb8(a * 0.25 + fc * (0.45 + 0.55 * a))
    }
}

private func csDist2(_ a: [Int], _ b: [Int]) -> Int { (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]) }
private func csDist(_ a: [Int], _ b: [Int]) -> Double { JS.round(Double(csDist2(a, b)).squareRoot() * 10) / 10 }

/// The film whose face-on and grazing colours over `base` come closest to `face` and `grazing` (`solveColourshift` in TS), as the tool returns it.
public func solveColourshift(_ face: String, _ grazing: String, _ base: String = "#111111") throws -> JSONObject {
    guard let f = parseHexColour(face) else { throw PaintEditorError("face \"\(face)\" is not a colour; use #rrggbb.") }
    guard let g = parseHexColour(grazing) else { throw PaintEditorError("grazing \"\(grazing)\" is not a colour; use #rrggbb.") }
    guard let b = parseHexColour(base) else { throw PaintEditorError("base \"\(base)\" is not a colour; use #rrggbb.") }
    var bestCost = Int.max
    var best = (thickness: 0.0, ior: 0.0, face: [0, 0, 0], grazing: [0, 0, 0])
    for i in 0 ... 180 {
        let thickness = Double(100 + 5 * i)
        for j in 0 ... 16 {
            let ior = Double(120 + 5 * j) / 100
            let cf = colourshiftColour(thickness, ior, b, 1)
            let cg = colourshiftColour(thickness, ior, b, COLOURSHIFT_GRAZING_COS)
            let cost = csDist2(cf, f) + csDist2(cg, g)
            if cost < bestCost {
                bestCost = cost
                best = (thickness, ior, cf, cg)
            }
        }
    }
    let fd = csDist(best.face, f)
    let gd = csDist(best.grazing, g)
    return [
        "iridescence": ["thickness": .number(best.thickness), "ior": .number(best.ior)],
        "base": .string(csHex(b)),
        "face": ["wanted": .string(csHex(f)), "shows": .string(csHex(best.face)), "distance": .number(fd)],
        "grazing": ["wanted": .string(csHex(g)), "shows": .string(csHex(best.grazing)), "distance": .number(gd)],
        "close": .bool(fd <= COLOURSHIFT_CLOSE && gd <= COLOURSHIFT_CLOSE),
    ]
}

/// The handler of the colourshift tool (`colourshift-tools.ts`).
func paintColourshiftHandlers() -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["solve_colourshift"] = { a in
        let x = try SolveColourshiftArguments(a)
        return .object(try solveColourshift(x.face, x.grazing, x.base ?? "#111111"))
    }
    return h
}
