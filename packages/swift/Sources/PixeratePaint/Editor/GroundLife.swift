import Foundation
import PixerateCore
import PixerateRaster

/**
 * Living grounds (`paint-editor/ground-life.ts`, #965): a surface that grows through the paint. As
 * ground time passes the ground sows mycelium spores into the lowest paint layer, preferring spots
 * that hold paint, and grows its colonies there with the biopaint engine. Sowing is integer-exact
 * (spore debt in thousandths, sites from `cultureHash32`), as in TS.
 */

/// A surface's life settings (`settings.life`).
public struct GroundLifeSettings: Equatable, Sendable {
    public var spores: Double
    public var growth: Double
    public var size: Double
    public var color: String
    public var reach: Double
    public var appetite: Double
    public var digest: Double
    public var glow: Double
    public var whileClosed: Bool

    var json: JSONValue {
        [
            "spores": .number(spores), "growth": .number(growth), "size": .number(size), "color": .string(color),
            "reach": .number(reach), "appetite": .number(appetite), "digest": .number(digest), "glow": .number(glow),
            "whileClosed": .bool(whileClosed),
        ]
    }

    init(spores: Double, growth: Double, size: Double, color: String, reach: Double, appetite: Double, digest: Double, glow: Double, whileClosed: Bool) {
        self.spores = spores
        self.growth = growth
        self.size = size
        self.color = color
        self.reach = reach
        self.appetite = appetite
        self.digest = digest
        self.glow = glow
        self.whileClosed = whileClosed
    }

    /// Reads settings already checked by `normalizeGroundLife` (as a surface stores them).
    init?(_ v: JSONValue?) {
        guard let o = v?.objectValue else { return nil }
        spores = o["spores"]?.numberValue ?? 2
        growth = o["growth"]?.numberValue ?? 120
        size = o["size"]?.numberValue ?? 16
        color = o["color"]?.stringValue ?? "#5d6b3c"
        reach = o["reach"]?.numberValue ?? 8
        appetite = o["appetite"]?.numberValue ?? 0.8
        digest = o["digest"]?.numberValue ?? 0.2
        glow = o["glow"]?.numberValue ?? 0
        whileClosed = o["whileClosed"]?.boolValue ?? false
    }
}

/// The most spores one run of ground time sows (more owed is dropped).
public let MAX_GROUND_SPORES_PER_RUN = 64
/// The most culture ticks one run of ground time grows.
public let MAX_GROUND_GROWTH_TICKS = 2000
/// Places a spore tries before settling on bare ground.
private let SITE_TRIES = 16

/// What the ground has sown so far (`doc.groundLife`): spores sown, and the spore debt carried in thousandths.
public struct GroundSowing: Equatable, Sendable {
    public var sown: Int
    public var carry: Int
    public init(sown: Int, carry: Int) {
        self.sown = sown
        self.carry = carry
    }
}

/// Checks merged life settings and fills the defaults (`normalizeGroundLife`).
func normalizeGroundLife(_ input: JSONObject) throws -> GroundLifeSettings {
    func shown(_ v: JSONValue) -> String { v.numberValue.map(jsText) ?? jsTemplate(v) }
    func ranged(_ name: String, _ d: Double, _ lo: Double, _ hi: Double, _ unit: String = "") throws -> Double {
        let v = input[name] ?? .number(d)
        guard let n = v.finite, n >= lo, n <= hi else {
            throw PaintEditorError("life: \(name) \(shown(v)) is out of range; use \(jsText(lo))..\(jsText(hi))\(unit).")
        }
        return n
    }
    let spores = try ranged("spores", 2, 0.1, 32, " per ground hour")
    let growth = try ranged("growth", 120, 1, 480, " culture ticks per ground hour")
    let size = try ranged("size", 16, 4, 128, " px")
    let reach = try ranged("reach", 8, 1, 100, " cluster sizes")
    let appetite = try ranged("appetite", 0.8, 0, 1)
    let digest = try ranged("digest", 0.2, 0, 1)
    let glow = try ranged("glow", 0, 0, 1)
    let c = input["color"] ?? .string("#5d6b3c")
    guard let color = c.stringValue, color.count == 7, color.hasPrefix("#"), color.dropFirst().allSatisfy(\.isHexDigit) else {
        let text = c.stringValue.map { "\"\($0)\"" } ?? shown(c)
        throw PaintEditorError("life: color \(text) must be a #rrggbb hex colour.")
    }
    guard let whileClosed = (input["whileClosed"] ?? .bool(false)).boolValue else { throw PaintEditorError("life: whileClosed must be true or false.") }
    return GroundLifeSettings(
        spores: spores, growth: growth, size: size, color: color.lowercased(), reach: reach,
        appetite: appetite, digest: digest, glow: glow, whileClosed: whileClosed
    )
}

/// The culture facet the ground's colonies grow with.
func groundCulture(_ life: GroundLifeSettings) -> CultureSettings {
    CultureSettings(reach: life.reach, appetite: life.appetite, digest: life.digest, glow: life.glow)
}

/// How many spores `groundHours` sows on top of the debt `carry` (thousandths), and the debt left.
func sporesOwed(_ carry: Int, _ groundHours: Double, _ spores: Double) -> (count: Int, carry: Int) {
    let owed = carry + Int(JS.round(groundHours * spores * 1000))
    let whole = Int((Double(owed) / 1000).rounded(.down))
    return (min(MAX_GROUND_SPORES_PER_RUN, whole), owed - whole * 1000)
}

/// Where spore number `index` lands, in document pixels (`sporeSite`).
func sporeSite(_ index: Int, _ paperSeed: Int, _ width: Int, _ height: Int, _ hasPaint: (Int, Int) -> Bool) -> (x: Int, y: Int) {
    var x = 0
    var y = 0
    let seed = UInt32(truncatingIfNeeded: paperSeed)
    for t in 0..<SITE_TRIES {
        let h = cultureHash32(imul32(index + 1, 0x9e37_79b1) ^ imul32(t + 1, 0x85eb_ca6b) ^ seed)
        x = Int(h % UInt32(width))
        y = Int(cultureHash32(h ^ 0x27d4_eb2d) % UInt32(height))
        if hasPaint(x, y) { break }
    }
    return (x, y)
}

/// The seed of spore number `index`'s colony.
func sporeSeed(_ index: Int, _ paperSeed: Int) -> Int {
    Int(Int32(bitPattern: cultureHash32(imul32(index + 1, 0x5bd1_e995) ^ UInt32(truncatingIfNeeded: paperSeed))))
}

extension PaintEditorController {
    /// The surface's life settings (#965), when the ground is alive.
    public func groundLifeSettings(_ d: PaintDocumentState? = nil) -> GroundLifeSettings? {
        GroundLifeSettings((d ?? doc).surface?.rules["settings"]?.objectValue?["life"])
    }

    /// The layer a living ground sows into: the lowest visible, unlocked hand-painted pixel layer.
    func groundLifeLayer(_ d: PaintDocumentState) -> RasterLayer? {
        let wetIds = Set(wet.wetLayerIds())
        return flattenLayers(d.layers).first { l in
            groundRemembers(d, l, wetIds) && l.visible && !isLayerLocked(l.locks, .pixels)
        }
    }

    /// Real hours a `whileClosed` ground (memory or life) has to catch up since the painting was saved.
    func groundPendingHours(_ now: Double) -> Double {
        let closed = groundMemorySettings()?.whileClosed == true || groundLifeSettings()?.whileClosed == true
        var hours = 0.0
        if closed, let at = doc.groundTimeAt, at.isFinite, now > at { hours = min(MAX_GROUND_CATCH_UP_HOURS, (now - at) / 3_600_000) }
        return JS.round(hours * 1e6) / 1e6
    }

    /// What a living ground is doing (`getGroundLife`).
    public func getGroundLife(now: Double = Date().timeIntervalSince1970 * 1000) -> JSONObject {
        let settings = groundLifeSettings()
        let layer = settings != nil ? groundLifeLayer(doc) : nil
        let culture = layer.flatMap { doc.cultures?.get($0.id) }
        return [
            "lives": .bool(settings != nil),
            "life": settings?.json ?? .null,
            "rate": .number(groundRate()),
            "layerId": layer.map { .string($0.id) } ?? .null,
            "sown": .number(Double(doc.groundLife?.sown ?? 0)),
            "tipsAlive": .number(Double(culture?.tips.count ?? 0)),
            "status": .string(culture?.status ?? "extinct"),
            "pendingHours": .number(groundPendingHours(now)),
        ]
    }

    /// A living ground's share of a run of ground time (`runGroundLife`).
    func runGroundLife(_ base: PaintDocumentState, _ life: GroundLifeSettings, _ groundHours: Double) -> (doc: PaintDocumentState, result: JSONValue) {
        var d = base
        let layer = groundLifeLayer(d)
        let owed = sporesOwed(d.groundLife?.carry ?? 0, groundHours, life.spores)
        let sownBefore = d.groundLife?.sown ?? 0
        let count = layer != nil ? owed.count : 0
        d = d.with { $0.groundLife = GroundSowing(sown: sownBefore + count, carry: owed.carry) }
        guard let layer else {
            return (d, ["layerId": .null, "sown": 0, "ticks": 0, "segmentsAdded": 0, "tipsAlive": 0, "status": "extinct"])
        }
        let width = d.canvas.width
        let height = d.canvas.height
        let paperSeed = d.paper.seed
        let ox = layer.pixelOffset.x
        let oy = layer.pixelOffset.y
        let surface = layer.pixelSurface
        let culture = groundCulture(life)
        let rgb = hexToRgb8(life.color)
        let color = [rgb[0], rgb[1], rgb[2]]
        let original = d.cultures?.get(layer.id)
        var current = original
        for i in 0..<count {
            let index = sownBefore + i
            let site = sporeSite(index, paperSeed, width, height) { x, y in readPixel(surface, x - ox, y - oy)[3] > 0 }
            current = seedCultureFromStroke(
                existing: current,
                points: [Point2(x: Double(site.x - ox), y: Double(site.y - oy))],
                brushSize: life.size,
                color: color,
                culture: culture,
                strokeSeed: sporeSeed(index, paperSeed),
                beforeSurface: surface,
                afterSurface: surface,
                canvasWidth: width,
                canvasHeight: height,
                offsetX: ox,
                offsetY: oy
            ).culture
        }
        if count > 0, let current {
            var cultures = d.cultures ?? OrderedMap()
            cultures.set(layer.id, current)
            d = d.with { $0.cultures = cultures }
        }
        let ticks = min(MAX_GROUND_GROWTH_TICKS, Int(JS.round(groundHours * life.growth)))
        let alive = !(current?.tips.isEmpty ?? true)
        var segmentsAdded = 0
        if ticks > 0, alive {
            let stepped = stepCulturesInternal([layer.id], ticks, base: d)
            d = stepped.nextDoc
            for (lid, data) in stepped.events { d = withPaintEvent(d, kind: "culture-grow", layerId: lid, data: data.json) }
            segmentsAdded = stepped.layerResults.first?.segmentsAdded ?? 0
        }
        let after = d.cultures?.get(layer.id)
        return (d, [
            "layerId": .string(layer.id),
            "sown": .number(Double(count)),
            "ticks": .number(Double(alive ? ticks : 0)),
            "segmentsAdded": .number(Double(segmentsAdded)),
            "tipsAlive": .number(Double(after?.tips.count ?? 0)),
            "status": .string(after?.status ?? "extinct"),
        ])
    }
}
