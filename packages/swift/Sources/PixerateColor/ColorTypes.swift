import Foundation

public struct RgbaColor: Equatable, Hashable, Sendable, Codable {
    public var r: Double
    public var g: Double
    public var b: Double
    public var a: Double

    public init(r: Double, g: Double, b: Double, a: Double = 1) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }
}

public struct HsvColor: Equatable, Hashable, Sendable, Codable {
    public var h: Double
    public var s: Double
    public var v: Double
    public var alpha: Double

    public init(h: Double, s: Double, v: Double, alpha: Double = 1) {
        self.h = h
        self.s = s
        self.v = v
        self.alpha = alpha
    }
}

public struct HslColor: Equatable, Hashable, Sendable, Codable {
    public var h: Double
    public var s: Double
    public var l: Double
    public var alpha: Double

    public init(h: Double, s: Double, l: Double, alpha: Double = 1) {
        self.h = h
        self.s = s
        self.l = l
        self.alpha = alpha
    }
}

public struct OklabColor: Equatable, Hashable, Sendable, Codable {
    public var l: Double
    public var a: Double
    public var b: Double
    public var alpha: Double

    public init(l: Double, a: Double, b: Double, alpha: Double = 1) {
        self.l = l
        self.a = a
        self.b = b
        self.alpha = alpha
    }
}

public struct OklchColor: Equatable, Hashable, Sendable, Codable {
    public var l: Double
    public var c: Double
    public var h: Double
    public var alpha: Double

    public init(l: Double, c: Double, h: Double, alpha: Double = 1) {
        self.l = l
        self.c = c
        self.h = h
        self.alpha = alpha
    }
}

public enum ColorFormat: String, CaseIterable, Sendable, Codable {
    case hex
    case rgb
    case hsl
    case oklab
    case oklch
    case p3
}

public enum ContrastLevel: String, Sendable, Codable {
    case aaa = "AAA"
    case aa = "AA"
    case fail
}

public enum ColorWheel: String, CaseIterable, Sendable, Codable {
    case ryb
    case rgb
}

public enum HarmonyKind: String, CaseIterable, Sendable, Codable {
    case complementary
    case splitComplementary = "split-complementary"
    case analogous
    case triadic
    case tetradic
    case square
    case monochromatic
}

public enum GradientInterpolationSpace: String, CaseIterable, Sendable, Codable {
    case pigment
    case oklab
    case oklch
    case srgb
    case srgbLinear = "srgb-linear"
}

public struct ColorGradientStop: Identifiable, Equatable, Hashable, Sendable, Codable {
    public var id: String
    public var offset: Double
    public var color: String
    public var alpha: Double
    public var midpoint: Double

    public init(
        id: String,
        offset: Double,
        color: String,
        alpha: Double = 1,
        midpoint: Double = 0.5
    ) {
        self.id = id
        self.offset = offset
        self.color = color
        self.alpha = alpha
        self.midpoint = midpoint
    }
}

public struct ColorSamplePoint: Equatable, Hashable, Sendable, Codable {
    public var x: Double
    public var y: Double

    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
}
