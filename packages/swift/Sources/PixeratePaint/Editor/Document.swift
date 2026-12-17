import Foundation
import PixerateCore
import PixerateRaster

/**
 * The paint editor's document (`paint-editor/document.ts`): a canvas (size and resolution), a
 * paper, and the shared raster layer stack (pixel layers and groups with masks, clipping, locks
 * and blend modes). Layers are immutable and share tiles, so a history entry is a reference to a
 * whole document state.
 */

/// A layer of the paint editor: the shared stack's pixel layers and groups.
public typealias PaintLayer = RasterLayer

/// Canvas size limits (pixels per side).
public let MIN_CANVAS_SIDE = 1
public let MAX_CANVAS_SIDE = 16384
public let DEFAULT_DPI = 300.0

public struct PaintCanvas: Equatable, Sendable {
    public var width: Int
    public var height: Int
    /// Pixels per inch, for print sizes and PSD resolution (default 300).
    public var dpi: Double

    public var json: JSONValue { ["width": .number(Double(width)), "height": .number(Double(height)), "dpi": .number(dpi)] }
}

/// A change a replay repeats besides strokes, recorded with how many strokes came before it.
public struct PaintEvent: Equatable {
    public var at: Int
    public var kind: String
    public var layerId: String
    public var data: JSONObject?
    /// A `live-strokes` event's strokes as painted (in memory only; saved, they are `data.strokes`).
    var strokes: [RecordedStroke]?
    /// The object a saved event was read from: TS keeps saved events verbatim (other fields, a
    /// `data` that is not an object), so it is written back with only the fields changed since set over it.
    var saved: JSONObject?
    /// Which event object this is (the TS core tells logged events apart by object identity: a scheme replay's log).
    var key = newStrokeKey()

    public static func == (a: PaintEvent, b: PaintEvent) -> Bool { a.at == b.at && a.kind == b.kind && a.layerId == b.layerId && a.data == b.data }

    public var json: JSONValue {
        if let saved {
            var o = saved
            if at != savedWholeNumber(saved["at"]) { o["at"] = .number(Double(at)) }
            if kind != saved["kind"]?.stringValue { o["kind"] = .string(kind) }
            if layerId != saved["layerId"]?.stringValue { o["layerId"] = .string(layerId) }
            if data != saved["data"]?.objectValue { o["data"] = data.map { .object($0) } ?? Optional<JSONValue>.none }
            return .object(o)
        }
        var o: JSONObject = ["at": .number(Double(at)), "kind": .string(kind), "layerId": .string(layerId)]
        if let data { o["data"] = .object(data) }
        return .object(o)
    }
}

/// The kinds of paint event a saved document may hold (`readDocument`).
let PAINT_EVENT_KINDS = ["fill", "fill-region", "clear", "flatten", "stickers", "live-strokes", "magnets", "cure-ferrofluid", "culture-grow"]

extension PaintEvent {
    /// A saved paint event as `readDocument` keeps it: an integer `at`, a string `layerId` and a known
    /// `kind`; nil otherwise. A `live-strokes` event's strokes are read from `data.strokes`, which replays paint.
    public init?(json raw: JSONValue) {
        guard let r = raw.objectValue, let at = savedWholeNumber(r["at"]), let layerId = r["layerId"]?.stringValue,
              let kind = r["kind"]?.stringValue, PAINT_EVENT_KINDS.contains(kind) else { return nil }
        let data = r["data"]?.objectValue
        let strokes = kind == "live-strokes" ? data?["strokes"]?.arrayValue?.compactMap(normalizeBrushStroke) : nil
        self.init(at: at, kind: kind, layerId: layerId, data: data, strokes: strokes)
        saved = r
    }
}

/// Everything one undo step restores. Treated as immutable: changes make a copy (`with`).
public final class PaintDocumentState {
    public var canvas: PaintCanvas
    public var paper: PaperSettings
    /// What the painting is on (#967): the surface chosen with `setSurface`, whose ground is
    /// `paper`. nil: the paper on its own (`surfaceOfPaper`).
    public var surface: PaintSurface?
    /// Bottom to top.
    public var layers: [PaintLayer]
    public var activeLayerId: String?
    /// Every committed stroke, oldest first.
    public var strokes: [RecordedStroke]
    /// Changes besides strokes that a replay repeats (fills, clears), in order.
    public var paintEvents: [PaintEvent]?
    /// Live stroke layers: each layer's strokes, bottom first (its pixels are drawn from them).
    public var liveStrokes: OrderedMap<String, [RecordedStroke]>?
    /// Pixel layers' editable strokes (#902): the strokes painted since the layer's last flattening
    /// point, kept editable over the pixels under them. See `StrokeTail` and `StrokeTails.swift`.
    public var strokeTails: OrderedMap<String, StrokeTail>?
    /// Light paint: each layer's light channel (layers without light are missing).
    public var light: OrderedMap<String, TiledSurface>?
    /// UV-fluorescent ink: each layer's 4-channel RGBA fluorescence surface in layer space.
    public var fluor: OrderedMap<String, TiledSurface>?
    /// Thermochromic ink: each layer's 4-channel RGBA `[hotR, hotG, hotB, thresholdByte]` surface in layer space.
    public var thermo: OrderedMap<String, TiledSurface>?
    /// Photochromic and hydrochromic ink: each layer's 4-channel `[R, G, B, code]` chroma surface in layer space (`Chromic.swift`).
    public var chroma: OrderedMap<String, TiledSurface>?
    /// Glow-in-the-dark paint: each layer's 4-channel `[R, G, B, amount]` phosphor surface in layer space (`Glow.swift`).
    public var phosphor: OrderedMap<String, TiledSurface>?
    /// Marbling baths (#1084): a layer's ground and the drops and combs that draw it (`Marbling.swift`).
    public var marbling: OrderedMap<String, MarblingBath>?
    /// Coarse 1/4-resolution document heat field (`HEAT_SCALE = 4`).
    public var heat: HeatField?
    /// Ferrofluid paint: each layer's liquid ferrofluid channel (layers without ferrofluid are missing).
    public var ferro: OrderedMap<String, TiledSurface>?
    /// Ferrofluid Rosensweig parameters per layer (wavelength and critical field threshold).
    public var ferroSettings: OrderedMap<String, FerroSettings>?
    /// Magnets placed on the canvas that pull liquid ferrofluid into Rosensweig relief spikes.
    public var magnets: [PaintMagnet]?
    /// Portals painted with the portal brush (#1011): a stroke into one comes out of the others.
    public var portals: [PaintPortal]?
    /// Echo paint (#838): the echo clock and the echoes waiting on it (nil: none scheduled yet).
    public var echoes: EchoState?
    /// Gravity paint (#840): the wells strokes with a gravity brush laid (nil: none).
    public var gravityWells: [GravityWell]?
    /// Undead paint (#834): the undead clock and the undead strokes it watches.
    public var undead: UndeadState?
    /// Shy paint (#839): the shy strokes it watches and how far each has fled.
    public var shy: ShyState?
    /// Infection paint (#831): the infection clock and the outbreaks it watches.
    public var infection: InfectionState?
    /// Elastic paint (#832): the elastic clock and the springy strokes it moves.
    public var elastic: ElasticState?
    /// Biopaint (`culture`): each layer's living mycelial colony and thread occupancy channel.
    public var cultures: OrderedMap<String, LayerCultureState>?
    /// Whether living cultures catch up elapsed growth when a saved painting is reopened.
    public var growWhileClosed: Bool?
    /// Epoch milliseconds when cultures last grew (recorded on save when `growWhileClosed` is true).
    public var lastGrownAt: Double?
    /// Ground memory (#965): per pixel layer, the paint taken off it that a surface with `memory` remembers.
    public var groundMemory: OrderedMap<String, TiledSurface>?
    /// Epoch milliseconds when ground time last passed or the painting was saved, for `memory.whileClosed`.
    public var groundTimeAt: Double?
    /// Living grounds (#965): spores a surface with `life` has sown, and the spore debt it carries.
    public var groundLife: GroundSowing?
    /// Where this document's (0, 0) is in the coordinates of the canvas it grew from (missing = 0, 0).
    public var origin: LayerOffset?
    /// Effect layers: the provider effect each is drawn from (layer id → effect).
    public var effectLayers: OrderedMap<String, PaintEffectSource>?
    /// Effect paper: a provider generator drawn over the paper, under the paint.
    public var paperEffect: PaintPaperEffect?
    /// Authored effects: effects written at run time, kept with their source (`authored.<name>` ids).
    public var authoredEffects: OrderedMap<String, PaintAuthoredEffect>?
    /// Image paint (#1092): the reference images brushes paint into view (`image.<id>` effect paint), by id.
    public var paintImages: OrderedMap<String, PaintImage>?
    /// Sticker layers: each layer's stickers, bottom first (its pixels are drawn from them).
    public var stickers: OrderedMap<String, [Sticker]>?
    /// Thick paint: each layer's height and material channels (layers without relief are missing).
    public var thick: OrderedMap<String, ThickChannels>?
    /// Wet-media events (tilt, settings, drying, wet paper) with the clock they happened at, for replays.
    public var wetEvents: [WetEvent]?
    /// Time-machine ageing setting persisted with the document.
    public var age: PaintAgeSettings?
    /**
     * Pixel layers holding pixels the stroke log doesn't have (imported, merged, moved or transformed
     * pixels…), each with the change that put them there. A replay can't rebuild these layers, so
     * they keep the side of a dual colour they were painted in whatever the colour scheme (#720).
     * Kept by the editor on every commit; saved (extension `unlogged`) whenever there are any, with
     * `unloggedComplete: true` when the save keeps the stroke log and the marks are known to be
     * complete. A document opened without that flag (saved before the marks were kept, or without
     * its log) has its layers marked or checked against the log on opening (`colorSchemeView`).
     */
    public var unlogged: OrderedMap<String, String>?

    public init(canvas: PaintCanvas, paper: PaperSettings, layers: [PaintLayer], activeLayerId: String?, strokes: [RecordedStroke]) {
        self.canvas = canvas
        self.paper = paper
        self.layers = layers
        self.activeLayerId = activeLayerId
        self.strokes = strokes
    }

    /// A copy with `change` applied (`{ ...doc, ... }`).
    public func with(_ change: (PaintDocumentState) -> Void) -> PaintDocumentState {
        let d = PaintDocumentState(canvas: canvas, paper: paper, layers: layers, activeLayerId: activeLayerId, strokes: strokes)
        d.surface = surface
        d.paintEvents = paintEvents
        d.liveStrokes = liveStrokes
        d.strokeTails = strokeTails
        d.light = light
        d.fluor = fluor
        d.thermo = thermo
        d.chroma = chroma
        d.phosphor = phosphor
        d.marbling = marbling
        d.heat = heat.map(cloneHeatField)
        d.ferro = ferro
        d.ferroSettings = ferroSettings
        d.magnets = magnets
        d.portals = portals
        d.echoes = echoes
        d.gravityWells = gravityWells
        d.undead = undead
        d.shy = shy
        d.infection = infection
        d.elastic = elastic
        d.cultures = cultures
        d.growWhileClosed = growWhileClosed
        d.lastGrownAt = lastGrownAt
        d.groundMemory = groundMemory
        d.groundTimeAt = groundTimeAt
        d.groundLife = groundLife
        d.origin = origin
        d.effectLayers = effectLayers
        d.paperEffect = paperEffect
        d.authoredEffects = authoredEffects
        d.paintImages = paintImages
        d.stickers = stickers
        d.thick = thick
        d.wetEvents = wetEvents
        d.age = age
        d.unlogged = unlogged
        change(d)
        return d
    }
}

private let nextLayerId = Locked(1)

/**
 * A new layer id, as the TS core makes them: `pl`, the clock and a counter, both in base 36. The clock
 * keeps it apart from the ids in a document saved by an earlier launch, whose counter also began at 1.
 */
public func newPaintLayerId() -> String {
    let n = nextLayerId.with { v -> Int in defer { v += 1 }; return v }
    let ms = Int64((Date().timeIntervalSince1970 * 1000).rounded(.down))
    return "pl\(String(ms, radix: 36))\(String(n, radix: 36))"
}

extension String {
    func leftPad(_ n: Int, _ c: Character = "0") -> String { count >= n ? self : String(repeating: c, count: n - count) + self }
}

/// Whether a string is an id this editor generates (layers `pl…`, layer styles `fx_…_…`).
public func isGeneratedPaintId(_ value: String) -> Bool {
    value.range(of: "^(pl[0-9a-z]{9,}|[a-z]+_[0-9a-z]{8,}_[0-9a-z]+)$", options: .regularExpression) != nil
}

/// An empty, visible, normal pixel layer.
public func createPaintLayer(_ name: String, id: String = newPaintLayerId()) -> PaintLayer {
    RasterLayer(id: id, name: name, content: .pixel(surface: emptySurface(4), offset: LayerOffset(x: 0, y: 0), fillOpacity: nil))
}

public struct PaintDocumentError: Error, LocalizedError {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
}

/// Validates and rounds a canvas size; throws a `PaintDocumentError` that says what is wrong.
public func normalizeCanvas(width: Double?, height: Double?, dpi rawDpi: Double?) throws -> PaintCanvas {
    func side(_ v: Double?, _ what: String) throws -> Int {
        guard let v, v.isFinite else { throw PaintDocumentError("\(what) must be a number of pixels (\(MIN_CANVAS_SIDE)..\(MAX_CANVAS_SIDE)).") }
        let n = JS.round(v)
        if n < Double(MIN_CANVAS_SIDE) || n > Double(MAX_CANVAS_SIDE) { throw PaintDocumentError("\(what) \(jsText(n)) is out of range; use \(MIN_CANVAS_SIDE)..\(MAX_CANVAS_SIDE) pixels.") }
        return Int(n)
    }
    let dpi = rawDpi ?? DEFAULT_DPI
    if !dpi.isFinite || dpi < 1 || dpi > 10000 { throw PaintDocumentError("dpi \(jsText(dpi)) is out of range; use 1..10000.") }
    return PaintCanvas(width: try side(width, "width"), height: try side(height, "height"), dpi: JS.round(dpi * 100) / 100)
}

/// A blank document: one empty layer over the paper.
public func createPaintDocument(width: Double?, height: Double?, dpi: Double?, paper: JSONObject) throws -> PaintDocumentState {
    let canvas = try normalizeCanvas(width: width ?? 2048, height: height ?? 1536, dpi: dpi)
    let layer = createPaintLayer("Layer 1")
    return PaintDocumentState(canvas: canvas, paper: normalizePaper(paper), layers: [layer], activeLayerId: layer.id, strokes: [])
}

// MARK: - Layer helpers

extension RasterLayer {
    var isPixel: Bool { type == "pixel" }
    var pixelSurface: TiledSurface { surface ?? emptySurface(4) }
    var pixelOffset: LayerOffset { offset ?? LayerOffset(x: 0, y: 0) }

    /// A copy with any property replaced (name and locks too, which `with` keeps).
    func copy(id: String? = nil, name: String? = nil, visible: Bool? = nil, opacity: Double? = nil, blend: GroupBlendMode? = nil, clipped: Bool? = nil, mask: RasterMask?? = nil, locks: LayerLocks?? = nil, effects: LayerEffects?? = nil, temporary: Bool?? = nil, content: Content? = nil) -> RasterLayer {
        RasterLayer(
            id: id ?? self.id, name: name ?? self.name, visible: visible ?? self.visible, opacity: opacity ?? self.opacity, blend: blend ?? self.blend,
            clipped: clipped ?? self.clipped, mask: mask ?? self.mask, locks: locks ?? self.locks, effects: effects ?? self.effects, edge: edge,
            temporary: temporary ?? self.temporary, generator: generator, vectorMask: vectorMask,
            content: content ?? self.content
        )
    }

    /// A pixel layer with other pixels (and offset).
    func withSurface(_ surface: TiledSurface, offset: LayerOffset? = nil) -> RasterLayer {
        guard case .pixel(_, let o, let f) = content else { return self }
        return copy(content: .pixel(surface: surface, offset: offset ?? o, fillOpacity: f))
    }
}

/// Layer locks as JSON (only the locks that are set).
func locksJSON(_ l: LayerLocks?) -> JSONObject {
    var o = JSONObject()
    guard let l else { return o }
    if let v = l.pixels { o["pixels"] = .bool(v) }
    if let v = l.transparency { o["transparency"] = .bool(v) }
    if let v = l.position { o["position"] = .bool(v) }
    if let v = l.all { o["all"] = .bool(v) }
    return o
}
