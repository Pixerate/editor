import Foundation
import PixerateCore
import PixerateRaster

/**
 * `PaintEditorController` (`paint-editor/controller.ts`): the natural-media paint editor's state,
 * framework-free.
 *
 * - The document (canvas, paper, the shared raster layer stack, recorded strokes) is immutable
 *   and tiled copy-on-write; each undo step is a reference to a whole document state.
 * - `paintStroke` paints a whole stroke from data (agents, tests, replays).
 * - The brush, colour, Mixer Brush load, view and hand are editor state, not undo steps.
 * - Rendering goes through the shared compositor with the paper as its bottom layer.
 *
 * Wet media run on the TS core's TypeScript kernel on this thread (`PaintWetLayers`); thick paint
 * is lit at render time (`LitCache`). Stamp tips are refused with a message naming what is missing.
 */

/// A refusal with a message that says what is wrong and how to fix it.
public struct PaintEditorError: Error, LocalizedError, CustomStringConvertible {
    public let message: String
    public init(_ message: String) { self.message = message }
    public var errorDescription: String? { message }
    public var description: String { message }
}

/// The view: zoom, pan, rotation and mirroring (view state only).
public struct PaintView: Equatable {
    public var zoom: Double = 1
    public var panX: Double = 0
    public var panY: Double = 0
    public var rotation: Double = 0
    public var mirror: Bool = false

    public var json: JSONValue { ["zoom": .number(zoom), "pan": pointJSON(panX, panY), "rotation": .number(rotation), "mirror": .bool(mirror)] }
}

public let MIN_ZOOM = 0.02
public let MAX_ZOOM = 64.0

/// Degrees into -180..180.
func normalizeRotation(_ deg: Double) -> Double {
    if !deg.isFinite { return 0 }
    var r = deg.truncatingRemainder(dividingBy: 360)
    if r > 180 { r -= 360 }
    if r <= -180 { r += 360 }
    return JS.round(r * 1000) / 1000
}

func viewMatrix(_ view: PaintView, _ canvas: PaintCanvas, _ vw: Double, _ vh: Double) -> Affine {
    let a = (view.rotation * Double.pi) / 180
    let z = view.zoom
    let m = view.mirror ? -1.0 : 1.0
    let cos = JS.cos(a) * z
    let sin = JS.sin(a) * z
    let cx = Double(canvas.width) / 2, cy = Double(canvas.height) / 2
    let sx = vw / 2 + view.panX, sy = vh / 2 + view.panY
    let A = cos * m, B = -sin, C = sin * m, D = cos
    return [A, B, C, D, sx - (A * cx + B * cy), sy - (C * cx + D * cy)]
}

/// Movable 3D point light source in canvas coordinates (`PaintPointLight`).
public struct PaintPointLight: Equatable, Sendable {
    public var x: Double = 0
    public var y: Double = 0
    public var z: Double = 95
    public var color: String = "#fff5e6"
    public var intensity: Double = 1.5
    public var radius: Double = 260

    public init(x: Double = 0, y: Double = 0, z: Double = 95, color: String = "#fff5e6", intensity: Double = 1.5, radius: Double = 260) {
        self.x = x
        self.y = y
        self.z = z
        self.color = color
        self.intensity = intensity
        self.radius = radius
    }

    public var json: JSONValue {
        ["x": .number(x), "y": .number(y), "z": .number(z), "color": .string(color), "intensity": .number(intensity), "radius": .number(radius)]
    }
}

public let DEFAULT_POINT_LIGHT = PaintPointLight()

/// The lighting of thick paint (`thick.ts`): kept for `get_canvas_info`.
public struct PaintLighting: Equatable, Sendable {
    public var azimuth = 315.0
    public var elevation = 40.0
    public var relief = 0.7
    public var point: PaintPointLight? = nil
    public var emissiveCast: Double? = nil

    public init(azimuth: Double = 315.0, elevation: Double = 40.0, relief: Double = 0.7, point: PaintPointLight? = nil, emissiveCast: Double? = nil) {
        self.azimuth = azimuth
        self.elevation = elevation
        self.relief = relief
        self.point = point
        self.emissiveCast = emissiveCast
    }

    public var json: JSONValue {
        var o: JSONObject = ["azimuth": .number(azimuth), "elevation": .number(elevation), "relief": .number(relief)]
        if let point { o["point"] = point.json }
        if let emissiveCast, emissiveCast > 0 { o["emissiveCast"] = .number(emissiveCast) }
        return .object(o)
    }
}

/// A swatch: a colour and its name.
public struct Swatch: Equatable, Sendable {
    public var color: String
    public var name: String?
    /// A gradient swatch's gradient.
    public var paint: PaintGradientSource?
    public init(color: String, name: String? = nil) {
        self.color = color
        self.name = name
    }
    public var json: JSONValue {
        var o: JSONObject = ["color": .string(color)]
        if let name { o["name"] = .string(name) }
        if let paint { o["paint"] = paint.json }
        return .object(o)
    }
}

public let DEFAULT_SWATCHES: [Swatch] = [
    Swatch(color: "#f7f5ee", name: "Warm white"), Swatch(color: "#f3d23a", name: "Lemon yellow"), Swatch(color: "#c8912f", name: "Yellow ochre"),
    Swatch(color: "#d23a2a", name: "Warm red"), Swatch(color: "#9e1f3d", name: "Crimson"), Swatch(color: "#8a4a2b", name: "Burnt earth"),
    Swatch(color: "#2f3f9e", name: "Deep blue"), Swatch(color: "#1d6f8f", name: "Cool blue"), Swatch(color: "#4f6e2c", name: "Leaf green"),
    Swatch(color: "#25221f", name: "Warm black"),
]

/// A layer as panels and tools describe it.
public struct PaintLayerInfo {
    public var id: String
    public var name: String
    public var type: String
    public var visible: Bool
    public var opacity: Double
    public var blend: String
    public var clipped: Bool
    public var locks: JSONObject
    public var active: Bool
    public var bounds: RasterRect?
    public var liveStrokes: Int?
    public var effects: Int?
    public var temporary: Bool?
    public var parentId: String?
    public var depth: Int

    public var json: JSONValue {
        var o: JSONObject = ["id": .string(id), "name": .string(name), "type": .string(type), "visible": .bool(visible), "opacity": .number(opacity), "blend": .string(blend), "clipped": .bool(clipped), "locks": .object(locks), "active": .bool(active), "bounds": rectJSON(bounds)]
        if let liveStrokes { o["liveStrokes"] = .number(Double(liveStrokes)) }
        if let effects { o["effects"] = .number(Double(effects)) }
        if temporary == true { o["temporary"] = true }
        o["parentId"] = parentId.map { .string($0) } ?? .null
        o["depth"] = .number(Double(depth))
        return .object(o)
    }
}

/// What a stroke starts from (all optional: the editor's brush, colour and active layer by default).
public struct PaintStrokeInit {
    public var layerId: String?
    public var color: String?
    /**
     * A light / dark pair as the colour, instead of `color` (`PaintStrokeInit.color` as a
     * `DualColor`): recorded with the stroke (`RecordedStroke.dualColor`); on a stroke layer the
     * document draws its light side and the view the viewer's (`setColorScheme`); on a pixel layer
     * it paints the scheme's side.
     */
    public var dualColor: PaintDualColor?
    /// A paint source (colour or gradient) for this stroke.
    public var paint: JSONValue?
    public var brushId: String?
    /// Engine settings over the brush (`brushChanges` of a facet patch).
    public var brush: JSONObject?
    public var seed: Int?
    public var copies: [Affine]?
    public var load: MixerLoad?
    /// A whole engine brush laid over the brush (a replay's recorded brush): it keeps that brush's id.
    public var fixedBrush: PaintBrush?
    /// Snap the points to the perspective guide (default false).
    public var snapToPerspective: Bool?
    /// Use the editor's stencils (default true); `maskStencils` replaces its mask stencils.
    public var stencils: Bool?
    public var maskStencils: [Stencil]?
    /// How the ground takes this stroke's paint instead of the surface's `deposit` (replays pass the
    /// one recorded with the stroke; `.some(nil)`: none).
    public var deposit: SurfaceDeposit??
    /// The portal exits to paint (#1011) instead of watching the document's portals: replays pass
    /// the ones recorded with the stroke (`[]`: none). nil: a live or tool stroke opens exits as it enters portals.
    public var portalExits: [PortalExit]?
    /// Scraper brushes: the layers to cut through, top to bottom, instead of the visible unlocked
    /// pixel layers from the top (replays pass `RecordedStroke.scrapeLayerIds`).
    public var scrapeLayerIds: [String]?
    /// Where the stroke starts (a tracing image that samples colours gives a stroke without colour its colour there).
    public var start: Point2?
    /// The stroke's points, when known ahead of time (for path-mapped effect paint).
    public var points: [PenPoint]?
    /// Antimatter replays: the exact layer ids to target regardless of current visibility.
    public var targets: [String]?
    public init(layerId: String? = nil, color: String? = nil, paint: JSONValue? = nil, brushId: String? = nil, brush: JSONObject? = nil, seed: Int? = nil, copies: [Affine]? = nil, load: MixerLoad? = nil) {
        self.layerId = layerId
        self.color = color
        self.paint = paint
        self.brushId = brushId
        self.brush = brush
        self.seed = seed
        self.copies = copies
        self.load = load
    }
}

final class HistoryEntry {
    let label: String
    /// Who made the step: `user`, or `agent:<id>` (see `withOrigin`).
    let origin: String
    var before: PaintDocumentState
    var after: PaintDocumentState
    var guides: (before: PaintGuides, after: PaintGuides)?
    /// Steps that change the UV light (a surface that owns it): the light before and after.
    var uvLight: (before: UvLightSettings, after: UvLightSettings)?
    /// Steps that change the room light (a surface that owns it): the light before and after.
    var roomLight: (before: RoomLightSettings, after: RoomLightSettings)?
    /// Wet steps: the wet simulation before and after (`lost` once dropped for memory: undo then leaves the paint dry).
    var wet: (before: WetSnapshot?, after: WetSnapshot?, lost: Bool)?
    init(label: String, origin: String = "user", before: PaintDocumentState, after: PaintDocumentState) {
        self.label = label
        self.origin = origin
        self.before = before
        self.after = after
    }
}

func parseColor(_ value: JSONValue?, _ what: String = "color") throws -> String {
    guard let s = value?.stringValue, isHexColor(s.trimmingCharacters(in: .whitespacesAndNewlines)) else {
        throw PaintEditorError("\(what) is \(value.map { $0.stringified() } ?? "undefined"); use #rrggbb, e.g. \"#2a4b8d\".")
    }
    return s.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
}

func rgbaOf(_ hex: String) -> [Int] { hexToRgb8(hex) + [255] }

func rgbToHex(_ r: Double, _ g: Double, _ b: Double) -> String {
    "#" + [r, g, b].map { String(Int(JS.round(Swift.min(255, Swift.max(0, $0)))), radix: 16).leftPad(2) }.joined()
}

/// `{ x, y }` moved.
private func movePoint(_ p: LayerOffset, _ dx: Int, _ dy: Int) -> LayerOffset { LayerOffset(x: p.x + dx, y: p.y + dy) }

/// Counter for `lightingGpuOwner` prefixes.
private let lightingGpuOwnerCounter = Locked(0)

public final class PaintEditorController {
    private var suppressDocEmit = false
    public internal(set) var doc: PaintDocumentState { didSet { if !suppressDocEmit { emit() } } }
    func setDocSilently(_ next: PaintDocumentState) {
        suppressDocEmit = true
        doc = next
        suppressDocEmit = false
    }
    var undoStack: [HistoryEntry] = []
    var redoStack: [HistoryEntry] = []
    /**
     Bumped on every change to the painting (a committed step, undo, redo, opening a document), not
     on wet-paint frames or view changes (`documentRevision` in `controller.ts`). It moves before the
     document is assigned, so the change's emit sees it; `createPaintEditorDocument` counts those emits.
     */
    public internal(set) var documentRevision = 0
    let historyLimit: Int
    public let brushLibrary: BrushLibrary
    lazy var stickers = StickersSlot(nil, fallback: editorStickerLibrary)
    public let stickerArt = StickerArtCache()
    public var rasterizeSticker: StickerRasterizer = defaultStickerRasterizer
    /// Image sources strokes draw with: the brush library's and the open painting's (saved with it).
    public let brushSources = BrushSourceArtCache()
    /// `trace_image_strokes` fields per image source and simplify settings.
    let traceFields = TraceFieldCache()
    /// Art for stamp tips and tip grain: image sources from `brushSources`, or provider stickers from `stickerArt`.
    public var stampArt: StampArtLookup {
        { [weak self] ref in
            guard let self else { return nil }
            if isBrushSourceRef(ref) { return self.brushSources.get(ref) }
            return self.stickerArt.get(ref, self.stickerArt.variantFor(ref, dark: self.colorScheme == "dark"))?.stampArt
        }
    }
    public internal(set) var brush: PaintBrush { didSet { emit() } }
    /// The active brush as facets (what `get_brush` and the brush editor show).
    var brushSpec: Brush
    var brushEntries: [LibraryBrush] { didSet { emit() } }
    public internal(set) var color: String { didSet { emit() } }
    public internal(set) var secondaryColor = "#ffffff" { didSet { emit() } }
    /// Gradient paint the editor paints with instead of the one colour, or nil.
    var gradient: PaintGradientSource? { didSet { emit() } }
    public internal(set) var mixerLoad = EMPTY_MIXER_LOAD { didSet { emit() } }
    public internal(set) var view = PaintView() { didSet { emit() } }
    public internal(set) var hand: String { didSet { emit() } }
    public internal(set) var colorLocked = false { didSet { emit() } }
    var colorScheme = "light"
    var brushColour: JSONValue?
    /// Stroke layers in the colour scheme (`ControllerColorScheme.swift`): one cached view surface per layer.
    var schemeViews: [String: SchemeView] = [:]
    /// Dual-colour strokes as the scheme shows them, by `RecordedStroke.key` (`schemeCopies` in TS).
    var schemeCopies: [Int: (scheme: String, stroke: RecordedStroke)] = [:]
    /// Set while a stroke is painted for the document rather than the view (`runStroke` on a stroke layer): dual colours take this side.
    var paintScheme: String?
    /// The replay of the document in the colour scheme (`SchemeReplay.swift`), while pixel layers need one.
    var schemeReplay: SchemeReplay?
    /// Set on the headless editors replays paint into: they never replay themselves.
    var replayTarget = false
    /// The paper a scheme replay's editor was made with (another paper means a fresh replay).
    var replayPaper: PaperSettings?
    var schemeNeedsCache: (doc: PaintDocumentState, scheme: String, check: OpenedCheck?, checked: Int, value: SchemeNeeds)?
    /**
     * The check of a document opened without a complete `unlogged` ledger (#720): the pixel layers the
     * stroke log names but whose pixels it may not have, compared with a replay of the log once the
     * scheme needs one of them (`startOpenedCheck`). View state: never saved or undone.
     */
    var openedCheck: OpenedCheck?
    /// The dry that ends an opened document's log (`openedWetLog`): what opening the file does, so a save it still ends is not written.
    var openedDry: WetEvent?
    /// Wet events logged only to dry a layer before a change outside the log (`dryLayersFirst`), by key: they don't put that change in the log.
    var preludeDry = Set<Int>()
    /**
     * How long the scheme's replay works before it pauses for a frame (ms), when a host runs it
     * from a view (`runSchemeReplay`); nil (default) only yields between pieces of work, as the TS
     * replay's `setTimeout(0)` does.
     */
    public var schemeReplayFrameMs: Double?
    var schemeReplaySliceStart = 0.0
    /// How many replay editors this editor has made (`createReplayTarget`; tests check a replay is kept current, not rebuilt).
    var replayTargetsMade = 0
    /// Called each time the scheme's replay lets the host in (benchmarks measure the longest wait between two).
    var schemeReplayYieldObserver: (() -> Void)?
    /// Painting guides (symmetry, perspective, tracing, references, stencils).
    public internal(set) var guides: PaintGuides { didSet { emit() } }
    var nextStencilId = 1
    /// Top-level fields of the opened document this editor does not read, written back on save (`extensions`).
    var extensions = JSONObject()
    var nextReferenceId = 1
    var nextMagnetId = 1
    var stencilCache: (key: [Stencil], size: String, mask: PaintSelection?)?
    /// The undo step `group` is building, if any.
    var grouping: (label: String, before: PaintDocumentState, changed: Bool)?
    /// The undo step `groupLive` is painting over time (a director's `strokes`), if any: it refuses other work until it ends.
    var liveGroup: PaintLiveGroup?
    /// Where each stroke object painted (by `RecordedStroke.key`), as learnt when it was painted or drawn.
    var paintedBounds: [Int: RasterRect?] = [:]
    /// Each layer's light spill (missing: the default).
    var lightSpills: [String: LightSpill] = [:]
    /// Each lit layer's glow tiles and spill between frames (`lightCaches` in `controller.ts`).
    var lightCaches: [String: LightCache] = [:]
    var previewing = false
    /// View-only vortex winding animations (`ControllerVortexAnimation.swift`).
    let vortexPlayback = VortexPlayback()
    /// View-only post-stroke gradient colour cycle animations (`ControllerGradientCycleAnimation.swift`).
    let gradientCyclePlayback = GradientCyclePlayback()
    let filmSettlePlayback = FilmSettlePlayback()
    /// The mixing pad and the pads kept by name.
    let pad = MixingPad()
    var savedPads: [SavedMixingPad] = []
    var nextPadId = 1
    public internal(set) var swatches: [Swatch] = DEFAULT_SWATCHES { didSet { emit() } }
    var seedCounter = 1
    var strokeCounter = 1
    public internal(set) var lighting = PaintLighting() { didSet { emit() } }
    var emitterCache: (surfaces: [ObjectIdentifier], scalars: [Double], layerIds: [String], keep: [TiledSurface], emitters: [LightEmitter])? = nil
    public internal(set) var viewTilt = PaintViewTilt() { didSet { emit() } }
    private var library: LibraryCancellable?
    /// Change listeners (`subscribe`) and how many changes there have been.
    var listeners: [UUID: () -> Void] = [:]
    /// History listeners (`onCommit`), in the order they subscribed.
    var commitListeners: [(id: UUID, fn: (PaintCommitEvent) -> Void)] = []
    /// Origins set by `withOrigin`, innermost last.
    var origins: [String] = []
    /// While above 0, `emit` waits: the change is announced once, after its commit event (`holdingEmits`).
    var emitHold = 0
    var emitHeld = false
    /// Listeners for the document being replaced (`onDocumentReplaced`).
    var documentListeners: [UUID: () -> Void] = [:]
    public internal(set) var version = 0
    /// What each recent change redrew (`emit`): rectangles (a stroke's dabs), or nil for anything, by version, oldest first.
    var dirtyLog: [(version: Int, rects: [RasterRect]?)] = []
    /// The version each compositor last composited (`compositeTiles(using:)`).
    var compositedVersions: [ObjectIdentifier: Int] = [:]
    /// The live stroke being painted from pointer input (`beginStroke`), if any.
    var liveStroke: PaintLiveStroke?
    /// The shy strokes the last committed step moved (for the stroke result, #839).
    var lastShyMoves: [ShyMove] = []
    /// The antimatter blast expansion animation (view only; `ControllerBlastAnimation.swift`).
    let blastAnimation = BlastAnimationState()
    /// The water-ripple outward propagation animation (view only; `ControllerRippleAnimation.swift`).
    let ripplePlayback = RipplePlayback()
    /// The compositor the canvas view draws with: its per-tile cache makes redraws touch only changed tiles.
    lazy var viewCompositor = createPaintCompositor()
    /// The editor's own sticker library (find_stickers, describe_sticker).
    let editorStickerLibrary = EditorStickers()
    /// The registered effects provider (`setEffectsProvider`), or nil.
    public internal(set) var effectsProvider: EffectProvider? { didSet { emit() } }
    /// Effect paint strokes paint with (`setEffectPaint`), and one still rendering.
    var effectPaint: PaintEffectPaint?
    var effectPaintPending: PaintEffectPaint?
    /// Rendered effect paints by key, most recently used last.
    var effectPaintPixels = OrderedMap<String, EffectPaintPixels>()
    /// Image paint (#1092): images the host is still preparing, or that failed, by id (editor state, not the document's).
    var imageStates = OrderedMap<String, PaintImageState>()
    /// The image source each cached image paint render was drawn from, by effect paint key.
    var imagePaintSrcs = OrderedMap<String, String>()
    /// Each described effect's path control name (`format: "svg-path"`), when it has one.
    var effectPathControls: [String: String] = [:]
    /// How many renders the running batch needs together (`prepareEffectPaints`; a synchronous replay reads them all).
    var effectPaintBatch = 0
    /// Bumped whenever the paint changes, so a slow `setEffectPaint` can tell it was overtaken.
    var paintEpoch = 0
    /// Live effect paint playback (`setEffectPlayback`) and the time the view shows.
    var effectPlayback: (playing: Bool, fps: Int) = (true, 30)
    var effectTime = 0.0
    /// The live effect frames the view shows (`animatedLayers`): each stroke layer's committed surface and the frame drawn from it.
    var effectFrames: [String: (base: TiledSurface, surface: TiledSurface)] = [:]
    /// Set while live strokes are drawn at a moment of their effects (`liveEffectAt`).
    var liveEffectAt: Double?
    /// What authored effects may do here (the `authoredEffects` option).
    public let authoredPolicy: AuthoredEffectsPolicy
    /// Whether authored effects in a provider's raw shader source are drawn through that provider.
    public let rawShaders: Bool
    /// The budgets for authored effects this editor was made with (`authoredEffectLimits`).
    public let authoredEffectLimits: AuthoredEffectLimits
    let authoredLimits: ResolvedAuthoredLimits
    /**
     * Draw live view frames of pixel expression authored effects with Metal when the device has
     * it (default true). Frames drawn on the GPU are view only and dropped once shown, so
     * exports, replays and saved pixels always come from the CPU renderer.
     */
    public var authoredEffectsGPU = true
    /// Relight live view frames of thick/sculptural/local lighting on Apple Metal when available (`thickLightingGPU`, default true).
    public var thickLightingGPU = true
    var lightingMetalEngine: ThickLightingMetalEngine? = nil
    /// Prefix of this editor's slots in the shared Metal engine, so editors never share a layer's textures.
    let lightingGpuOwner = "paint-editor-\(lightingGpuOwnerCounter.with { n -> Int in n += 1; return n })/"
    /// Slots the current view frame lit on the GPU (the others are freed after it).
    var lightingGpuFrameLayers = Set<String>()
    /// The light emitters of the last view frame, and of the last one each compositor drew (`compositeTiles`).
    var viewEmittersKey = ""
    var compositedEmitters: [ObjectIdentifier: String] = [:]

    deinit {
        // The shared Metal engine outlives editors: free this one's layer textures with it.
        lightingMetalEngine?.removeLayers(lightingGpuOwner)
    }
    var lightingGpuLastFrame = false
    var lightingGpuFallback: String? = nil

    public var thickLightingGPUStatus: (gpu: Bool, renderer: String?, reason: String?) {
        let renderer = lightingGpuLastFrame ? "metal" : lightingGpuFallback != nil ? "cpu" : nil
        return (thickLightingGPU, renderer, lightingGpuLastFrame ? nil : lightingGpuFallback)
    }
    /// The authored effects provider for the current `doc.authoredEffects` (made anew when they change).
    var authoredCache: (of: OrderedMap<String, PaintAuthoredEffect>?, provider: AuthoredEffectsProvider)?
    var catalogCache: (host: EffectProvider?, authored: AuthoredEffectsProvider, has: Bool, catalog: EffectProvider?)?
    /// The open effect authoring session, and what it was opened from.
    var authoring: (session: EffectAuthoringSession, from: String)?
    var authoringListeners: [UUID: () -> Void] = [:]
    /// Authored effects whose live playback stopped (too slow), with the reason.
    var frozenAuthored: [String: String] = [:]
    var slowAuthoredFrames: [String: Int] = [:]
    /// Set while live frames render, so authored effect renders are timed.
    var timingLiveFrames = false
    /// Effect paint keys rendered on the GPU for the view frame being drawn (dropped once it is shown).
    var gpuFrameKeys = Set<String>()
    /// `withEffectTime`: stroke layer surfaces at another moment, for one export (`frameOverride`).
    var frameOverride: [String: TiledSurface]?
    /// True while listeners hear a view-only frame (live effect paint): the canvas redraws, panels need not.
    public internal(set) var emittingViewFrame = false
    /// Wet media: the simulation, its settings and time.
    public private(set) var wet: PaintWetLayers!
    /// Set while an operation that changes wet paint runs: the simulation before it (for undo).
    var wetOp: WetOperation?
    /// Wet events (for replays) for the document being built.
    var pendingWetEvents: [WetEvent] = []
    /// The wet options this editor was made with (replay targets get the same).
    var wetOptions = PaintWetOptions()
    /// Backlit paper: the light through the paint as drawn, and through the committed painting (for the spill).
    let backlightView = BacklightCache()
    let backlightCommitted = BacklightCache()
    /// Lit tiles of thick layers, per layer.
    var litCaches: [String: LitCache] = [:]
    var reflectionCache: (surfaces: [ObjectIdentifier?], scalars: [Double], keep: [TiledSurface], env: ReflectionEnv)? = nil
    var refractionCache: (surfaces: [ObjectIdentifier?], scalars: [Double], keep: [TiledSurface], backdrop: RefractionBackdrop)? = nil
    /// UV blacklight setting and per-layer UV / thermochromic tile caches.
    public internal(set) var uvLight = DEFAULT_UV_LIGHT { didSet { emit() } }
    var uvCaches: [String: UvCache] = [:]
    var thermoCaches: [String: ThermoCache] = [:]
    var chromaCaches: [String: ChromaCache] = [:]
    /// The room's ordinary light (saved with the document, not undo steps).
    public internal(set) var roomLight = DEFAULT_ROOM_LIGHT { didSet { emit() } }
    /// How much light glow-in-the-dark paint holds (saved with the document; time passing, not undo steps).
    public internal(set) var glow = DEFAULT_GLOW { didSet { emit() } }
    /// The latest few marbling baths' outlines (each new operation moves them on instead of replaying the bath).
    var marblingStates: [(bath: MarblingBath, state: MarblingState)] = []
    /// The path of the marbling brush stroke `endStroke` last ended, for the caller to turn into bath operations.
    var endedMarblingStroke: (layerId: String, color: String, points: [PenPoint])?
    /// Non-destructive ageing preview and X-ray radiograph view.
    public internal(set) var age = DEFAULT_AGE { didSet { emit() } }
    public internal(set) var xrayView = false { didSet { emit() } }
    var xrayNodeCache: (version: Int, node: ViewLayer)?
    /// Tracked mutation exchanges (editor state, not saved in the document).
    var mutations: [MutationEntry] = []
    var nextMutationId = 1
    var mutationListeners: [UUID: (PaintMutationInfo) -> Void] = [:]
    var mutationAgentConnected = false
    var answeringMutation = false
    var heldEvaporation: [String: Double] = [:]
    var tempLayerTargets: [String: String] = [:]
    var lastMutationTick: Double?
    /// Biopaint (`culture`) playback state (paused after undo until next stroke or Grow).
    var culturePaused = false
    var cultureSpeed = 1.0
    /// The uncommitted live growth run (`playCultures`, ControllerCultureLive.swift), if any.
    var culturePreview: CulturePreview?
    /// A sticker drag in progress (`previewSticker`): the document before it, so the drop undoes in one step, and the one it showed last.
    var stickerPreview: (base: PaintDocumentState, shown: PaintDocumentState)?
    /// Extra sources of layers live growth must skip for now, by name (`animatingLayerIds`, which the vortex and blast animations wire into).
    var cultureGrowthHolds: [String: () -> Set<String>] = [:]
    /// Pending paint proposals (`PaintProposals`), shared between proposal tools and evolutionary stroke tools.
    private var attachedProposals: PaintProposals?
    public var proposals: PaintProposals {
        if let p = attachedProposals { return p }
        let p = PaintProposals(controller: self)
        attachedProposals = p
        return p
    }
    public func attachProposals(_ proposals: PaintProposals) {
        attachedProposals = proposals
    }

    private final class LibraryCancellable {
        let c: Cancellable
        init(_ c: Cancellable) { self.c = c }
        deinit { c.cancel() }
    }

    public init(width: Double? = nil, height: Double? = nil, dpi: Double? = nil, paper: JSONObject? = nil, paperPreset presetId: String? = nil, brushId: String? = nil, color: String? = nil, hand: String? = nil, historyLimit: Int? = nil, brushLibrary: BrushLibrary? = nil, wet wetOptions: PaintWetOptions = PaintWetOptions(), stickers: (any StickerProvider)? = nil, authoredEffects: AuthoredEffectsPolicy = .replay, rawShaders: Bool = false, authoredEffectLimits: AuthoredEffectLimits = AuthoredEffectLimits(), colorScheme: String? = nil) throws {
        self.historyLimit = Swift.max(1, historyLimit ?? 200)
        authoredPolicy = authoredEffects
        self.rawShaders = rawShaders
        self.authoredEffectLimits = authoredEffectLimits
        authoredLimits = authoredEffectLimits.resolved
        var paperRaw = paper ?? [:]
        if let presetId {
            guard let p = paperPreset(presetId) else { throw PaintEditorError("Unknown paper \"\(presetId)\". Call list_papers for the ids.") }
            paperRaw = p.json
        }
        doc = try createPaintDocument(width: width, height: height, dpi: dpi, paper: paperRaw)
        self.brushLibrary = brushLibrary ?? BrushLibrary()
        brushEntries = builtinLibraryBrushes
        let wanted = brushId ?? "pencil-6b"
        let start = brushEntries.first { $0.brush.id == wanted } ?? brushEntries.first { $0.brush.id == "pencil-6b" }!
        brush = renormalized(start.brush)
        brushSpec = start.spec
        self.color = try color.map { try parseColor(.string($0)) } ?? "#1f2937"
        self.hand = hand == "left" ? "left" : "right"
        // The host's colour scheme: light / dark brush colours resolve for it, and dual-colour paint shows in its side.
        self.colorScheme = colorScheme == "dark" ? "dark" : "light"
        guides = defaultGuides(doc.canvas)
        refreshBrushes()
        library = LibraryCancellable(self.brushLibrary.subscribe { [weak self] in self?.refreshBrushes() })
        wet = PaintWetLayers(PaintWetHost(
            canvas: { [unowned self] in doc.canvas },
            paper: { [unowned self] in doc.paper },
            layerSurface: { [unowned self] id in findLayer(doc.layers, id).flatMap { $0.layer.isPixel ? $0.layer.pixelSurface : nil } },
            updateSurfaces: { [unowned self] surfaces, rects in
                var layers = doc.layers
                for (id, surface) in surfaces where findLayer(layers, id) != nil { layers = mapLayer(layers, id) { $0.withSurface(surface) } }
                // Wet paint moving is not an undo step: keep the history's documents.
                if !surfaces.isEmpty { setDocSilentlyKeepingGrowth(doc.with { $0.layers = layers }) }
                emit(rects.isEmpty ? nil : rects)
            },
            layerLight: { [unowned self] id in doc.light?.get(id) },
            updateLights: { [unowned self] lights in
                let d = doc
                var rects: [RasterRect]? = []
                for (id, surface) in lights {
                    guard let l = findLayer(d.layers, id)?.layer else { continue }
                    if let r = lightDirty(d.light?.get(id), surface, lightSpills[id] ?? DEFAULT_LIGHT_SPILL, l.isPixel ? l.pixelOffset : LayerOffset(x: 0, y: 0)), rects != nil { rects! += r } else { rects = nil }
                }
                // Wet light moving is not an undo step either.
                setDocSilentlyKeepingGrowth(d.with { o in for (id, surface) in lights where findLayer(d.layers, id) != nil { o.settingLight(id, surface) } })
                // Light spills past its tiles (`computeSpill`): the rectangles are grown by how far the spill reaches (#824).
                emit(rects)
            },
            layerHeight: { [unowned self] id in doc.thick?.get(id)?.height },
            updateHeights: { [unowned self] heights in
                let d = doc
                setDocSilentlyKeepingGrowth(d.with { o in
                    var t = o.thick ?? OrderedMap()
                    for (id, height) in heights where findLayer(d.layers, id) != nil {
                        var ch = t.get(id) ?? emptyThickChannels()
                        ch.height = height
                        t.set(id, ch)
                    }
                    if !t.isEmpty { o.thick = t }
                })
                emit(nil)
            },
            changed: { [unowned self] in emit([]) }
        ), wetOptions)
        self.wetOptions = wetOptions
        if let stickers { setStickersProvider(stickers) }
    }

    // MARK: - History

    public var undoLabel: String? { undoStack.last?.label }
    public var redoLabel: String? { redoStack.last?.label }

    func commit(_ label: String, _ nextIn: PaintDocumentState, before beforeIn: PaintDocumentState? = nil) {
        // Live growth commits first as its own step, and its replay events carry into `next`.
        let flushed = flushCultureInto(nextIn, before: beforeIn ?? doc)
        let before = flushed.before
        let next = withElastic(label, withInfection(label, withUndead(label, withShy(label, withGroundMemory(label, withUnlogged(label, flushed.next, base: doc), base: doc), base: before), base: before), base: before), base: before)
        if grouping != nil {
            // Inside `group`: the change joins the group's one step.
            grouping!.changed = true
            documentRevision += 1
            doc = next
            return
        }
        let entry = HistoryEntry(label: label, origin: currentOrigin, before: before, after: next)
        if let op = wetOp {
            entry.wet = (op.before, wet.snapshot(), false)
            wetOp = nil
        }
        undoStack.append(entry)
        if undoStack.count > historyLimit { undoStack.removeFirst() }
        redoStack = []
        documentRevision += 1
        setDocSilently(next)
        trimWetHistory()
        // Commit listeners first, so a change feed hearing `emit` knows who made the step.
        notifyCommit(PaintCommitEvent(kind: .execute, label: label, origin: entry.origin))
        emit()
    }

    public func undo() -> String? {
        if liveStroke != nil || liveGroup != nil { return nil }
        flushCulturePreview()
        culturePaused = true
        clearBlastAnimation()
        clearRippleAnimation()
        guard let e = undoStack.popLast() else { return nil }
        redoStack.append(e)
        holdingEmits {
            undoStep(e)
        }
        notifyCommit(PaintCommitEvent(kind: .undo, label: e.label, origin: currentOrigin))
        emit()
        return e.label
    }

    private func undoStep(_ e: HistoryEntry) {
        let paper = doc.paper
        documentRevision += 1
        doc = e.before
        // Only a step that changed the age (bake_age) moves it; set_age is not an undo step, so the
        // restored document takes the current age and a save after undo keeps it.
        if e.before.age != e.after.age { age = e.before.age ?? DEFAULT_AGE } else { doc = withAge(doc) }
        if let g = e.guides { guides = g.before }
        if let u = e.uvLight { uvLight = u.before }
        if let r = e.roomLight { roomLight = r.before }
        if let w = e.wet {
            if paper != doc.paper { wet.paperChanged() }
            try? wet.restore(w.lost ? nil : w.before)
            if paper != doc.paper { wet.paperChanged() }
        }
        reconcileMutationsAfterUndo()
    }

    public func redo() -> String? {
        if liveStroke != nil || liveGroup != nil { return nil }
        flushCulturePreview()
        clearBlastAnimation()
        clearRippleAnimation()
        guard let e = redoStack.popLast() else { return nil }
        undoStack.append(e)
        holdingEmits {
            redoStep(e)
        }
        notifyCommit(PaintCommitEvent(kind: .redo, label: e.label, origin: currentOrigin))
        emit()
        return e.label
    }

    private func redoStep(_ e: HistoryEntry) {
        let paper = doc.paper
        documentRevision += 1
        doc = e.after
        if e.before.age != e.after.age { age = e.after.age ?? DEFAULT_AGE } else { doc = withAge(doc) }
        if let g = e.guides { guides = g.after }
        if let u = e.uvLight { uvLight = u.after }
        if let r = e.roomLight { roomLight = r.after }
        if let w = e.wet {
            try? wet.restore(w.lost ? nil : w.after)
            if paper != doc.paper { wet.paperChanged() }
        }
        reconcileMutationsAfterUndo()
    }

    /// The document with a paint event appended (for replays).
    func withPaintEvent(_ d: PaintDocumentState, kind: String, layerId: String, data: JSONObject? = nil, strokes: [RecordedStroke]? = nil) -> PaintDocumentState {
        d.with { $0.paintEvents = (d.paintEvents ?? []) + [PaintEvent(at: d.strokes.count, kind: kind, layerId: layerId, data: data, strokes: strokes)] }
    }

    // MARK: - Canvas and paper

    func resolvePaper(_ preset: String?) throws -> JSONObject? {
        guard let preset else { return nil }
        guard let p = paperPreset(preset) else { throw PaintEditorError("Unknown paper \"\(preset)\". Call list_papers for the ids.") }
        return p.json
    }

    /// Starts a new canvas: one empty layer over the paper (one undo step).
    public func newCanvas(width: Int?, height: Int?, dpi: Double?, paper: String?) throws -> PaintDocumentState {
        var currentPaper = doc.paper
        currentPaper.offset = nil
        let next = try createPaintDocument(width: Double(width ?? doc.canvas.width), height: Double(height ?? doc.canvas.height), dpi: dpi ?? doc.canvas.dpi, paper: try resolvePaper(paper) ?? currentPaper.json)
        // A new painting: the opened document's unknown fields are not written into it (and, as in TS, undo does not bring them back).
        extensions = JSONObject()
        guides.symmetry.center = Point2(x: Double(next.canvas.width) / 2, y: Double(next.canvas.height) / 2)
        guides.tracing = nil
        nextMagnetId = 1
        if wet.world != nil || !wet.patterns.isEmpty {
            beginWetOp()
            wet.reset()
        }
        resetMutations()
        clearBlastAnimation()
        clearRippleAnimation()
        age = DEFAULT_AGE
        xrayView = false
        // A new sheet of the same paper stays on the same surface.
        if paper == nil { next.surface = doc.surface }
        commit("New canvas", next)
        notifyDocumentReplaced()
        return next
    }

    /// Changes the canvas size (keeping the pixels where they are, anchored top-left) or resolution.
    public func setCanvas(width: Int?, height: Int?, dpi: Double?) throws -> PaintCanvas {
        let canvas: PaintCanvas
        do { canvas = try normalizeCanvas(width: Double(width ?? doc.canvas.width), height: Double(height ?? doc.canvas.height), dpi: dpi ?? doc.canvas.dpi) } catch let e as PaintDocumentError { throw PaintEditorError(e.message) }
        if wet.world != nil && (canvas.width != doc.canvas.width || canvas.height != doc.canvas.height) {
            // The wet simulation is canvas-sized: the paint dries first.
            dryLayersFirst(wet.wetLayerIds())
            wet.reset()
        }
        commit("Canvas size", withWetEvents(doc.with { $0.canvas = canvas }))
        return canvas
    }

    /**
     * Grows the canvas by `left`, `top`, `right` and `bottom` pixels without moving anything
     * relative to anything else (see the TS method). One undo step.
     */
    public func extendCanvas(left: Int?, top: Int?, right: Int?, bottom: Int?) throws -> JSONObject {
        func side(_ v: Int?, _ k: String) throws -> Int {
            let v = v ?? 0
            if v < 0 { throw PaintEditorError("\(k) is \(v); use a whole number of pixels to add, 0 or more.") }
            return v
        }
        let l = try side(left, "left"), t = try side(top, "top"), r = try side(right, "right"), b = try side(bottom, "bottom")
        if l == 0 && t == 0 && r == 0 && b == 0 { throw PaintEditorError("Nothing to extend: give left, top, right or bottom (pixels to add on that side) above 0.") }
        let was = doc.canvas
        let width = was.width + l + r
        let height = was.height + t + b
        if width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE {
            throw PaintEditorError("The canvas would be \(width)×\(height); the limit is \(MAX_CANVAS_SIDE) px per side. Extend by less (it is \(was.width)×\(was.height) now).")
        }
        // Wet layers whose paint moves still wet (their pixels are in canvas space, like the simulation's).
        var keptWet: [String] = []
        if wet.world != nil {
            if wet.canExtend(l, t) {
                keptWet = wet.wetLayerIds()
                if !keptWet.isEmpty { beginWetOp() }
            } else {
                // The wet simulation is canvas-sized: the paint dries first (one undo step with the change).
                dryLayersFirst(wet.wetLayerIds())
            }
        }
        var next = shiftDocument(withWetEvents(doc), l, t).with { $0.canvas = PaintCanvas(width: width, height: height, dpi: was.dpi) }
        if let h = next.heat { next = next.with { $0.heat = shiftHeatField(h, l, t, width, height) } }
        for id in keptWet {
            if let layer = findLayer(next.layers, id)?.layer, layer.isPixel {
                let dx = Double(layer.pixelOffset.x), dy = Double(layer.pixelOffset.y)
                let moved = layer.withSurface(translateSurface(layer.pixelSurface, dx, dy), offset: LayerOffset(x: 0, y: 0))
                next = next.with { d in
                    d.layers = mapLayer(next.layers, id) { _ in moved }
                    if let fl = next.fluor?.get(id) { d.settingFluor(id, translateSurface(fl, dx, dy)) }
                    if let th = next.thermo?.get(id) { d.settingThermo(id, translateSurface(th, dx, dy)) }
                    if let chr = next.chroma?.get(id) { d.settingChroma(id, translateSurface(chr, dx, dy)) }
                    if let ph = next.phosphor?.get(id) { d.settingPhosphor(id, translateSurface(ph, dx, dy)) }
                    if let c = next.cultures?.get(id) { d.settingCulture(id, translateLayerCulture(c, dx, dy, width, height)) }
                    if let m = next.groundMemory?.get(id), dx != 0 || dy != 0 { var g = next.groundMemory!; g.set(id, translateSurface(m, dx, dy)); d.groundMemory = g }
                    if let ch = next.thick?.get(id), (dx != 0 || dy != 0) {
                        var t = next.thick!
                        t.set(id, ThickChannels(height: translateSurface(ch.height, dx, dy), material: translateSurface(ch.material, dx, dy), film: translateSurface(ch.film, dx, dy), puff: ch.puff.map { translateSurface($0, dx, dy) }, puffStyle: ch.puffStyle.map { translateSurface($0, dx, dy) }, wax: ch.wax.map { translateSurface($0, dx, dy) }, flock: ch.flock.map { translateSurface($0, dx, dy) }, reflection: ch.reflection.map { translateSurface($0, dx, dy) }, sculpt: ch.sculpt.map { translateSurface($0, dx, dy) }, refraction: ch.refraction.map { translateSurface($0, dx, dy) }))
                        d.thick = t
                    }
                }
            }
        }
        if wet.world != nil || !wet.patterns.isEmpty {
            if !keptWet.isEmpty {
                try wet.extend(width, height, l, t, next.paper)
            } else {
                // Keep each layer's wet settings (a flow map's centre moves with the paint).
                let settings = wet.settings
                wet.reset()
                for (id, s) in settings {
                    var n = s
                    if let c = s.flow.center { n.flow.center = (c.x + Double(l), c.y + Double(t)) }
                    wet.settings.set(id, n)
                }
            }
        }
        // The new centre is (right − left, bottom − top) / 2 from the old one: pan by that on screen.
        let m = viewMatrix(view, was, 0, 0)
        let dx = Double(r - l) / 2, dy = Double(b - t) / 2
        view.panX = view.panX + m[0] * dx + m[1] * dy
        view.panY = view.panY + m[2] * dx + m[3] * dy
        let guidesBefore = guides
        if l != 0 || t != 0 { guides = shiftGuides(guides, l, t) }
        commit("Extend canvas", next)
        // The wet layers show the moved simulation (the same picture), now the document is the new size.
        if !keptWet.isEmpty { wet.syncDisplays() }
        if guides != guidesBefore { undoStack.last!.guides = (guidesBefore, guides) }
        let origin = next.origin ?? LayerOffset(x: 0, y: 0)
        return ["canvas": next.canvas.json, "rect": RasterRect(x: -l, y: -t, width: width, height: height).json, "origin": pointJSON(Double(origin.x), Double(origin.y))]
    }

    func shiftDocument(_ d: PaintDocumentState, _ dx: Int, _ dy: Int) -> PaintDocumentState {
        if dx == 0 && dy == 0 { return d }
        var layers = d.layers
        for l in flattenLayers(d.layers) where l.isPixel {
            layers = mapLayer(layers, l.id) { $0.withSurface($0.pixelSurface, offset: movePoint($0.pixelOffset, dx, dy)) }
        }
        let m: Affine = [1, 0, 0, 1, Double(dx), Double(dy)]
        return d.with { o in
            o.layers = layers
            o.paper.offset = movePoint(d.paper.offset ?? LayerOffset(x: 0, y: 0), dx, dy)
            o.origin = movePoint(d.origin ?? LayerOffset(x: 0, y: 0), -dx, -dy)
            o.strokes = d.strokes.map { s in
                var moved = varyStroke(s, m)
                if let st = s.stencils { moved.stencils = st.map { translateStencil($0, Double(dx), Double(dy)) } }
                return moved
            }
            if let live = d.liveStrokes {
                var out = OrderedMap<String, [RecordedStroke]>()
                for (id, list) in live { out.set(id, list.map { varyStroke($0, m) }) }
                o.liveStrokes = out
            }
            func moveStickers(_ list: [Sticker]) -> [Sticker] { list.map { var s = $0; s.x = JS.round((s.x + Double(dx)) * 100) / 100; s.y = JS.round((s.y + Double(dy)) * 100) / 100; return s } }
            func moveStroke(_ s: RecordedStroke) -> RecordedStroke {
                var moved = varyStroke(s, m)
                if let st = s.stencils { moved.stencils = st.map { translateStencil($0, Double(dx), Double(dy)) } }
                return moved
            }
            if let st = d.stickers {
                var out = OrderedMap<String, [Sticker]>()
                for (id, list) in st { out.set(id, moveStickers(list)) }
                o.stickers = out
            }
            if let mags = d.magnets {
                o.magnets = mags.map { m in
                    PaintMagnet(id: m.id, x: JS.round((m.x + Double(dx)) * 100) / 100, y: JS.round((m.y + Double(dy)) * 100) / 100, strength: m.strength, radius: m.radius)
                }
            }
            if let portals = d.portals { o.portals = portals.map { translatePortal($0, Double(dx), Double(dy)) } }
            if let events = d.wetEvents {
                o.wetEvents = events.map { e in
                    guard let data = e.data?.objectValue else { return e }
                    var e = e
                    func moved(_ r: JSONObject) -> JSONValue {
                        var r = r
                        if let x = r["x"]?.numberValue { r["x"] = .number(x + Double(dx)) }
                        if let y = r["y"]?.numberValue { r["y"] = .number(y + Double(dy)) }
                        return .object(r)
                    }
                    if e.kind == "dry", data["x"]?.numberValue != nil { e.data = moved(data) }
                    else if e.kind == "wet-paper", let r = data["rect"]?.objectValue { var d2 = data; d2["rect"] = moved(r); e.data = .object(d2) }
                    else if e.kind == "flow", let c = data["center"]?.objectValue { var d2 = data; d2["center"] = moved(c); e.data = .object(d2) }
                    else if e.kind == "seed-live-patterns", let pts = data["points"]?.arrayValue { var d2 = data; d2["points"] = .array(pts.compactMap { $0.objectValue.map(moved) }); e.data = .object(d2) }
                    return e
                }
            }
            // Replays repeat the events: their stickers and stroke layers' strokes move too.
            if let events = d.paintEvents {
                o.paintEvents = events.map { e in
                    var e = e
                    if e.kind == "stickers", let list = e.data?["stickers"]?.arrayValue {
                        e.data!["stickers"] = .array(moveStickers(list.compactMap(Sticker.init(json:))).map { .object($0.json) })
                    } else if e.kind == "magnets", let list = e.data?["magnets"]?.arrayValue {
                        let shifted = list.map { v -> JSONValue in
                            guard var mo = v.objectValue, let x = mo["x"]?.numberValue, let y = mo["y"]?.numberValue else { return v }
                            mo["x"] = .number(JS.round((x + Double(dx)) * 100) / 100)
                            mo["y"] = .number(JS.round((y + Double(dy)) * 100) / 100)
                            return .object(mo)
                        }
                        e.data!["magnets"] = .array(shifted)
                    } else if e.kind == "live-strokes", let strokes = e.strokes {
                        let moved = strokes.map(moveStroke)
                        e.strokes = moved
                        e.data!["strokes"] = .array(moved.map(recordedStrokeJSON))
                    } else if e.kind == "fill-region", var d2 = e.data {
                        if let x = d2["x"]?.numberValue, let y = d2["y"]?.numberValue {
                            d2["x"] = .number(x + Double(dx))
                            d2["y"] = .number(y + Double(dy))
                        }
                        if let pts = d2["points"]?.arrayValue {
                            d2["points"] = .array(pts.map { p in
                                guard let po = p.objectValue, let px = po["x"]?.numberValue, let py = po["y"]?.numberValue else { return p }
                                return pointJSON(px + Double(dx), py + Double(dy))
                            })
                        }
                        e.data = d2
                    } else if e.kind == "culture-grow", var d2 = e.data {
                        let dxFp = dx * 256, dyFp = dy * 256
                        if let fades = d2["fades"]?.arrayValue {
                            d2["fades"] = .array(fades.map { v in
                                guard var fo = v.objectValue, let x = fo["x"]?.numberValue, let y = fo["y"]?.numberValue else { return v }
                                fo["x"] = .number(x + Double(dx))
                                fo["y"] = .number(y + Double(dy))
                                return .object(fo)
                            })
                        }
                        if let segs = d2["segments"]?.arrayValue {
                            d2["segments"] = .array(segs.map { v in
                                guard var so = v.objectValue,
                                      let x0 = so["x0"]?.numberValue, let y0 = so["y0"]?.numberValue,
                                      let x1 = so["x1"]?.numberValue, let y1 = so["y1"]?.numberValue else { return v }
                                so["x0"] = .number(x0 + Double(dxFp))
                                so["y0"] = .number(y0 + Double(dyFp))
                                so["x1"] = .number(x1 + Double(dxFp))
                                so["y1"] = .number(y1 + Double(dyFp))
                                return .object(so)
                            })
                        }
                        e.data = d2
                    }
                    return e
                }
            }
        }
    }

    /// The guides moved by (dx, dy) document pixels with the paint (reference panels are on screen and stay).
    func shiftGuides(_ g: PaintGuides, _ dx: Int, _ dy: Int) -> PaintGuides {
        var out = g
        let fx = Double(dx), fy = Double(dy)
        out.symmetry.center = Point2(x: g.symmetry.center.x + fx, y: g.symmetry.center.y + fy)
        out.perspective.points = g.perspective.points.map { Point2(x: $0.x + fx, y: $0.y + fy) }
        if var t = g.tracing {
            t.rect.x += fx
            t.rect.y += fy
            out.tracing = t
        }
        out.stencils = g.stencils.map { translateStencil($0, fx, fy) }
        return out
    }

    /// Changes the paper: a library preset, and / or any of its settings (one undo step).
    public func setPaper(_ update: JSONObject) throws -> PaperSettings {
        var base = doc.paper
        if let preset = update["preset"]?.stringValue, preset != doc.paper.preset {
            guard let p = paperPreset(preset) else { throw PaintEditorError("Unknown paper \"\(preset)\". Call list_papers for the ids.") }
            base = p
        }
        var rest = update.without("preset")
        if let c = rest["color"] { _ = try parseColor(c, "paper color") }
        if let regions = rest["regions"] { try checkPaperRegions(regions) }
        rest["preset"] = .string(base.preset)
        if rest["offset"] == nil, let o = doc.paper.offset { rest["offset"] = pointJSON(Double(o.x), Double(o.y)) }
        var paper = normalizePaper(rest, base)
        let changed = update.without("preset").keys.filter { $0 != "name" }
        if !changed.isEmpty && update["preset"] == nil { paper.preset = base.preset }
        if wet.world != nil { beginWetOp() }
        // A grounded surface is its paper: another paper is no longer that surface.
        commit("Paper", doc.with { $0.paper = paper; if $0.surface?.family == "grounded" { $0.surface = nil } })
        wet.paperChanged()
        return paper
    }

    /// The paper at document point (x, y): its absorption, permeability, roughness, grain depth and
    /// colour there, and how much of each paper region covers it.
    public func samplePaper(_ x: Double, _ y: Double) throws -> PaperSample {
        let width = doc.canvas.width, height = doc.canvas.height
        if !(x.isFinite && y.isFinite) || x < 0 || y < 0 || x >= Double(width) || y >= Double(height) {
            throw PaintEditorError("(\(jsText(x)), \(jsText(y))) is off the canvas; use 0 ≤ x < \(width) and 0 ≤ y < \(height).")
        }
        let field = PaperRegionField(doc.paper)
        let px = JS.floor(x) + 0.5
        let py = JS.floor(y) + 0.5
        let v = field.at(px, py)
        func hex(_ n: Double) -> String {
            let s = String(Int(JS.round(Swift.min(255, Swift.max(0, n)))), radix: 16)
            return s.count < 2 ? "0" + s : s
        }
        return PaperSample(
            x: JS.floor(x), y: JS.floor(y), absorption: v.absorption, permeability: v.permeability, roughness: v.roughness, depth: v.depth,
            color: "#\(hex(v.color[0]))\(hex(v.color[1]))\(hex(v.color[2]))",
            regions: field.masks(px, py).enumerated().map { (index: $0.offset, coverage: $0.element) }
        )
    }

    /// The grain a fill catches on: none when neither the paper nor a paper region gives it depth.
    private func fillGrain(_ depth: Double, _ grainAmount: Double) -> PaperGrain? {
        if !(grainAmount > 0) { return nil }
        let grain = paperGrain(doc.paper)
        return depth > 0 || grain.depthAt != nil ? grain : nil
    }

    // MARK: - Layers

    public func getLayer(_ id: String) -> PaintLayer? { findLayer(doc.layers, id)?.layer }

    /// Every layer, top first, as panels and tools describe them.
    public func listLayers() -> [PaintLayerInfo] {
        var out: [PaintLayerInfo] = []
        func walk(_ list: [PaintLayer], _ parentId: String?, _ depth: Int) {
            for l in list.reversed() {
                out.append(describeLayer(l, parentId: parentId, depth: depth))
                if let c = l.children { walk(c, l.id, depth + 1) }
            }
        }
        walk(doc.layers, nil, 0)
        return out
    }

    public func describeLayer(_ l: PaintLayer, parentId: String?? = nil, depth: Int? = nil) -> PaintLayerInfo {
        let loc = findLayer(doc.layers, l.id)
        let parent: String? = parentId ?? loc?.parent?.id
        let d = depth ?? loc?.path.count ?? 0
        var bounds: RasterRect? = nil
        if l.isPixel {
            let fb = doc.fluor?.get(l.id).flatMap(contentBounds)
            if let b = unionRectOpt(unionRectOpt(contentBounds(l.pixelSurface), fb), doc.ferro?.get(l.id)?.bounds) { bounds = RasterRect(x: b.x + l.pixelOffset.x, y: b.y + l.pixelOffset.y, width: b.width, height: b.height) }
        } else {
            for c in flattenLayers(l.children ?? []) where c.isPixel { bounds = unionRectOpt(bounds, describeLayer(c, parentId: .some(l.id), depth: d + 1).bounds) }
        }
        let live = doc.liveStrokes?.get(l.id)
        let effects = l.effects.map(\.items.count) ?? 0
        let temporary = l.isPixel && l.temporary == true ? true : nil
        return PaintLayerInfo(id: l.id, name: l.name, type: l.type, visible: l.visible, opacity: l.opacity, blend: l.blend.rawValue, clipped: l.clipped, locks: locksJSON(l.locks), active: l.id == doc.activeLayerId, bounds: bounds, liveStrokes: live.map(\.count), effects: effects > 0 ? effects : nil, temporary: temporary, parentId: parent, depth: d)
    }

    func requireLayer(_ id: String) throws -> PaintLayer {
        guard let l = getLayer(id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        return l
    }

    /// The pixel layer a paint operation targets, checked for locks and visibility.
    func paintTarget(_ layerId: String?, _ what: String) throws -> PaintLayer {
        guard let id = layerId ?? doc.activeLayerId else { throw PaintEditorError("There is no active layer to \(what); add one with add_layer.") }
        let l = try requireLayer(id)
        if !l.isPixel { throw PaintEditorError("Layer \"\(l.name)\" is a group; \(what) a pixel layer inside it.") }
        if isLayerLocked(l.locks, .pixels) { throw PaintEditorError("Layer \"\(l.name)\" has its pixels locked; unlock it (update_layer locks) before you \(what) it.") }
        if !l.visible { throw PaintEditorError("Layer \"\(l.name)\" is hidden; show it (update_layer visible true) before you \(what) it.") }
        return l
    }

    public func setActiveLayer(_ id: String) throws {
        let targetId = tempLayerTargets[id] ?? id
        _ = try requireLayer(targetId)
        if doc.activeLayerId == targetId { return }
        // Selection of the active layer is editor state, not an undo step: keep the history's documents.
        doc = doc.with { $0.activeLayerId = targetId }
    }

    /// Adds a layer above the active one: `pixel` (default), `group`, or `strokes` (a live stroke layer).
    public func addLayer(name: String? = nil, type typeIn: String? = nil, aboveId: String? = nil, parentId: String?? = nil) throws -> PaintLayerInfo {
        let count = flattenLayers(doc.layers).count
        let type = typeIn ?? "pixel"
        let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let layerName = !trimmed.isEmpty ? trimmed : (type == "group" ? "Group \(count + 1)" : type == "strokes" ? "Strokes \(count + 1)" : "Layer \(count + 1)")
        let layer: PaintLayer = type == "group" ? RasterLayer(id: newPaintLayerId(), name: layerName, blend: .passThrough, content: .group(children: [], collapsed: nil)) : createPaintLayer(layerName)
        var parent: String? = nil
        var index: Int? = nil
        let above = aboveId ?? (parentId == nil ? doc.activeLayerId : nil)
        if let p = parentId ?? nil {
            let g = try requireLayer(p)
            if g.type != "group" { throw PaintEditorError("Layer \"\(g.name)\" is not a group; pass a group id as parentId.") }
            parent = g.id
        } else if let above {
            guard let loc = findLayer(doc.layers, above) else { throw PaintEditorError("Unknown layer \"\(above)\". Call list_layers for the ids.") }
            parent = loc.parent?.id
            index = loc.index + 1
        }
        let layers = insertLayer(doc.layers, layer, parent, index)
        commit(type == "group" ? "Add group" : type == "strokes" ? "Add stroke layer" : "Add layer", doc.with { d in
            d.layers = layers
            d.activeLayerId = layer.id
            if type == "strokes" {
                var live = d.liveStrokes ?? OrderedMap()
                live.set(layer.id, [])
                d.liveStrokes = live
            }
        })
        return describeLayer(layer)
    }

    public func updateLayer(_ id: String, _ update: JSONObject) throws -> PaintLayerInfo {
        let l = try requireLayer(id)
        if isLayerLocked(l.locks, .all) && update.keys.contains(where: { $0 != "locks" }) { throw PaintEditorError("Layer \"\(l.name)\" is fully locked; unlock it first (locks {all: false}).") }
        if let o = update["opacity"]?.numberValue, !(o >= 0 && o <= 1) { throw PaintEditorError("opacity \(jsText(o)) is out of range; use 0..1.") }
        var blend: GroupBlendMode? = nil
        if let b = update["blend"]?.stringValue {
            if isBlendMode(b) { blend = GroupBlendMode(rawValue: b) } else if l.type == "group" && b == "pass-through" { blend = .passThrough } else {
                throw PaintEditorError("Unknown blend mode \"\(b)\". Call get_canvas_info for the blend modes.")
            }
        }
        if let n = update["name"]?.stringValue, n.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw PaintEditorError("name is empty; give the layer a name.") }
        var locks: LayerLocks?? = nil
        if let u = update["locks"]?.objectValue {
            var merged = l.locks ?? LayerLocks()
            if let v = u["pixels"]?.boolValue { merged.pixels = v }
            if let v = u["transparency"]?.boolValue { merged.transparency = v }
            if let v = u["position"]?.boolValue { merged.position = v }
            if let v = u["all"]?.boolValue { merged.all = v }
            let any = merged.pixels == true || merged.transparency == true || merged.position == true || merged.all == true
            locks = .some(any ? merged : nil)
        }
        let next = l.copy(name: update["name"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), visible: update["visible"]?.boolValue, opacity: update["opacity"]?.numberValue, blend: blend, clipped: update["clipped"]?.boolValue, locks: locks)
        commit("Layer properties", doc.with { $0.layers = mapLayer(doc.layers, id) { _ in next } })
        return describeLayer(next)
    }

    public func removeLayer(_ id: String) throws -> JSONObject {
        let l = try requireLayer(id)
        if isLayerLocked(l.locks, .all) { throw PaintEditorError("Layer \"\(l.name)\" is fully locked; unlock it before removing it.") }
        let wetIds = wet.wetLayerIds().filter { $0 == id || (l.type == "group" && findLayer(l.children ?? [], $0) != nil) }
        if !wetIds.isEmpty {
            beginWetOp()
            for x in wetIds { try? wet.world?.removeLane(x) }
        }
        let layers = mapLayer(doc.layers, id) { _ in nil }
        var active = doc.activeLayerId
        if let a = active, findLayer(layers, a) == nil { active = flattenLayers(layers).filter(\.isPixel).last?.id }
        let removed = Set(flattenLayers([l]).map(\.id))
        commit("Remove layer", doc.with { d in
            d.layers = layers
            d.activeLayerId = active
            d.removingLight(Array(removed))
            d.removingFerro(Array(removed))
            d.removingFluor(Array(removed))
            d.removingThermo(Array(removed))
            d.removingChroma(Array(removed))
            d.removingPhosphor(Array(removed))
            d.removingMarbling(Array(removed))
            d.removingCultures(Array(removed))
            d.removingStickers(Array(removed))
            d.removingThick(Array(removed))
            if var live = d.liveStrokes {
                for k in removed { _ = live.delete(k) }
                d.liveStrokes = live
            }
        })
        return ["removed": .string(id), "activeLayerId": active.map { .string($0) } ?? .null]
    }

    public func duplicateLayer(_ id: String) throws -> PaintLayerInfo {
        if let pre = findLayer(doc.layers, id) {
            func inside(_ l: PaintLayer) -> [String] { l.type == "group" ? (l.children ?? []).flatMap(inside) : [l.id] }
            dryLayersFirst(inside(pre.layer))
        }
        guard let loc = findLayer(doc.layers, id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        var thick = doc.thick
        var live = doc.liveStrokes
        var stickers = doc.stickers
        var lightCopies: [(String, TiledSurface)] = []
        var ferroCopies: [(String, TiledSurface, FerroSettings?)] = []
        var fluorCopies: [(String, TiledSurface)] = []
        var thermoCopies: [(String, TiledSurface)] = []
        var chromaCopies: [(String, TiledSurface)] = []
        var phosphorCopies: [(String, TiledSurface)] = []
        var marblingCopies: [(String, MarblingBath)] = []
        var cultureCopies: [(String, LayerCultureState)] = []
        func copy(_ l: PaintLayer) -> PaintLayer {
            let nid = newPaintLayerId()
            if let list = stickers?.get(l.id) { stickers!.set(nid, list) }
            if let lit = doc.light?.get(l.id) { lightCopies.append((nid, lit)) }
            if let fer = doc.ferro?.get(l.id) { ferroCopies.append((nid, fer, doc.ferroSettings?.get(l.id))) }
            if let fl = doc.fluor?.get(l.id) { fluorCopies.append((nid, fl)) }
            if let th = doc.thermo?.get(l.id) { thermoCopies.append((nid, th)) }
            if let chr = doc.chroma?.get(l.id) { chromaCopies.append((nid, chr)) }
            if let ph = doc.phosphor?.get(l.id) { phosphorCopies.append((nid, ph)) }
            if let mb = doc.marbling?.get(l.id) { marblingCopies.append((nid, mb)) }
            if let c = doc.cultures?.get(l.id) { cultureCopies.append((nid, c)) }
            if let ch = thick?.get(l.id) { thick!.set(nid, ch) }
            if let spill = lightSpills[l.id] { lightSpills[nid] = spill }
            if let list = live?.get(l.id) {
                live!.set(nid, list.map { s in
                    var s = s
                    s.id = "s\(strokeCounter)"
                    strokeCounter += 1
                    s.layerId = nid
                    return s
                })
            }
            if case .group(let children, let collapsed) = l.content { return l.copy(id: nid, content: .group(children: children.map(copy), collapsed: collapsed)) }
            return l.copy(id: nid)
        }
        let dup = copy(loc.layer).copy(name: "\(loc.layer.name) copy")
        let layers = insertLayer(doc.layers, dup, loc.parent?.id, loc.index + 1)
        commit("Duplicate layer", withWetEvents(doc.with { d in
            d.layers = layers
            d.activeLayerId = dup.id
            if thick != nil { d.thick = thick }
            if lightCopies.count > 0 { var l = d.light ?? OrderedMap(); for (k, v) in lightCopies { l.set(k, v) }; d.light = l }
            for (k, v, s) in ferroCopies { d.settingFerro(k, v, settings: s) }
            if fluorCopies.count > 0 { var fl = d.fluor ?? OrderedMap(); for (k, v) in fluorCopies { fl.set(k, v) }; d.fluor = fl }
            if thermoCopies.count > 0 { var th = d.thermo ?? OrderedMap(); for (k, v) in thermoCopies { th.set(k, v) }; d.thermo = th }
            if chromaCopies.count > 0 { var chr = d.chroma ?? OrderedMap(); for (k, v) in chromaCopies { chr.set(k, v) }; d.chroma = chr }
            if phosphorCopies.count > 0 { var ph = d.phosphor ?? OrderedMap(); for (k, v) in phosphorCopies { ph.set(k, v) }; d.phosphor = ph }
            if marblingCopies.count > 0 { var mb = d.marbling ?? OrderedMap(); for (k, v) in marblingCopies { mb.set(k, v) }; d.marbling = mb }
            for (k, v) in cultureCopies { d.settingCulture(k, v) }
            if live != nil { d.liveStrokes = live }
            if stickers != nil { d.stickers = stickers }
        }))
        return describeLayer(dup)
    }

    /// Moves a layer to `index` (0 = bottom) within `parentId` (default its own parent; `null` = top level).
    public func moveLayer(_ id: String, _ index: Int, parentId: String?? = nil) throws -> PaintLayerInfo {
        guard let loc = findLayer(doc.layers, id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        let target: String? = parentId == nil ? loc.parent?.id : parentId!
        if let target {
            let g = try requireLayer(target)
            if g.type != "group" { throw PaintEditorError("Layer \"\(g.name)\" is not a group; pass a group id as parentId.") }
            if target == id || (loc.layer.type == "group" && findLayer(loc.layer.children ?? [], target) != nil) { throw PaintEditorError("A group cannot move into itself.") }
        }
        let without = mapLayer(doc.layers, id) { _ in nil }
        let siblings = target.map { findLayer(without, $0)!.layer.children ?? [] } ?? without
        if index < 0 || index > siblings.count { throw PaintEditorError("index \(index) is out of range; use 0..\(siblings.count) (0 is the bottom).") }
        let layers = insertLayer(without, loc.layer, target, index)
        commit("Move layer", doc.with { $0.layers = layers })
        return describeLayer(loc.layer)
    }

    /// Merges a pixel layer into the pixel layer below it (keeping the lower one's settings).
    public func mergeDown(_ id: String) throws -> PaintLayerInfo {
        if let pre = findLayer(doc.layers, id) {
            let sib = pre.parent?.children ?? doc.layers
            dryLayersFirst([id] + (pre.index > 0 ? [sib[pre.index - 1].id] : []))
        }
        guard let loc = findLayer(doc.layers, id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        let siblings = loc.parent?.children ?? doc.layers
        let below = loc.index > 0 ? siblings[loc.index - 1] : nil
        let upper = loc.layer
        guard upper.isPixel, let below, below.isPixel else { throw PaintEditorError("Merge down needs a pixel layer directly above another pixel layer in the same group.") }
        if isLayerLocked(below.locks, .pixels) { throw PaintEditorError("Layer \"\(below.name)\" has its pixels locked; unlock it to merge into it.") }
        var surface = emptySurface(4)
        if let rect = unionRectOpt(describeLayer(below).bounds, describeLayer(upper).bounds) {
            let base = RasterLayer(id: below.id, name: below.name, visible: true, opacity: 1, blend: .mode(.normal), clipped: false, mask: nil, locks: below.locks, effects: below.effects, edge: below.edge, content: below.content)
            // Thick paint on the upper layer merges as it is lit (its relief does not carry over).
            let upperLit = litLayers([upper])[0]
            let top = upper.visible ? upperLit : upperLit.copy(opacity: 0)
            let px = createPaintCompositor().composite([ViewLayer(base), ViewLayer(top)], rect, sources())
            surface = surfaceFromPixels(width: rect.width, height: rect.height, data: px, channels: 4, x: rect.x, y: rect.y)
        }
        let merged = below.withSurface(surface, offset: LayerOffset(x: 0, y: 0))
        let layers = mapLayer(mapLayer(doc.layers, upper.id) { _ in nil }, below.id) { _ in merged }
        let toDoc = { (t: TiledSurface?, l: PaintLayer) in t.map { translateSurface($0, Double(l.pixelOffset.x), Double(l.pixelOffset.y)) } }
        let lowerLight = doc.light?.get(below.id), upperLight = doc.light?.get(upper.id)
        let mergedLight = lowerLight != nil || upperLight != nil ? mergeLight(toDoc(lowerLight, below), upper.visible ? toDoc(upperLight, upper) : nil, translateSurface(upper.pixelSurface, Double(upper.pixelOffset.x), Double(upper.pixelOffset.y))) : nil
        let lowerFerro = doc.ferro?.get(below.id), upperFerro = doc.ferro?.get(upper.id)
        let mergedFerro = lowerFerro != nil || upperFerro != nil ? mergeFerro(toDoc(lowerFerro, below), upper.visible ? toDoc(upperFerro, upper) : nil, translateSurface(upper.pixelSurface, Double(upper.pixelOffset.x), Double(upper.pixelOffset.y))) : nil
        let mergedFerroSettings = (upper.visible && upperFerro != nil ? doc.ferroSettings?.get(upper.id) : nil) ?? doc.ferroSettings?.get(below.id)
        let lowerFluor = doc.fluor?.get(below.id), upperFluor = doc.fluor?.get(upper.id)
        let mergedFluor = lowerFluor != nil || upperFluor != nil ? mergeFourChannel(toDoc(lowerFluor, below), upper.visible ? toDoc(upperFluor, upper) : nil) : nil
        let lowerThermo = doc.thermo?.get(below.id), upperThermo = doc.thermo?.get(upper.id)
        let mergedThermo = lowerThermo != nil || upperThermo != nil ? mergeFourChannel(toDoc(lowerThermo, below), upper.visible ? toDoc(upperThermo, upper) : nil) : nil
        let lowerChroma = doc.chroma?.get(below.id), upperChroma = doc.chroma?.get(upper.id)
        let mergedChroma = lowerChroma != nil || upperChroma != nil
            ? mergeChroma(toDoc(lowerChroma, below), upper.visible ? toDoc(upperChroma, upper) : nil, upper.visible ? translateSurface(upper.pixelSurface, Double(upper.pixelOffset.x), Double(upper.pixelOffset.y)) : nil)
            : nil
        let lowerPhosphor = doc.phosphor?.get(below.id), upperPhosphor = doc.phosphor?.get(upper.id)
        let mergedPhosphor = lowerPhosphor != nil || upperPhosphor != nil ? mergeFourChannel(toDoc(lowerPhosphor, below), upper.visible ? toDoc(upperPhosphor, upper) : nil) : nil
        let canvasW = doc.canvas.width, canvasH = doc.canvas.height
        let toDocCulture = { (c: LayerCultureState?, l: PaintLayer) -> LayerCultureState? in
            guard let c else { return nil }
            return (l.pixelOffset.x != 0 || l.pixelOffset.y != 0)
                ? translateLayerCulture(c, Double(l.pixelOffset.x), Double(l.pixelOffset.y), canvasW, canvasH)
                : c
        }
        let mergedCulture = mergeLayerCultures(toDocCulture(doc.cultures?.get(below.id), below), upper.visible ? toDocCulture(doc.cultures?.get(upper.id), upper) : nil)
        commit("Merge down", withWetEvents(doc.with { d in
            d.layers = layers
            d.activeLayerId = below.id
            d.removingThick([upper.id])
            d.removingLight([upper.id, below.id])
            d.removingFerro([upper.id, below.id])
            d.removingFluor([upper.id, below.id])
            d.removingThermo([upper.id, below.id])
            d.removingChroma([upper.id, below.id])
            d.removingPhosphor([upper.id, below.id])
            d.removingMarbling([upper.id, below.id])
            d.removingCultures([upper.id, below.id])
            d.removingStickers([upper.id, below.id])
            if let mergedLight { var l = d.light ?? OrderedMap(); l.set(below.id, mergedLight); d.light = l }
            if let mergedFluor { var fl = d.fluor ?? OrderedMap(); fl.set(below.id, mergedFluor); d.fluor = fl }
            if let mergedThermo { var th = d.thermo ?? OrderedMap(); th.set(below.id, mergedThermo); d.thermo = th }
            if let mergedChroma { var chr = d.chroma ?? OrderedMap(); chr.set(below.id, mergedChroma); d.chroma = chr }
            if let mergedPhosphor { var ph = d.phosphor ?? OrderedMap(); ph.set(below.id, mergedPhosphor); d.phosphor = ph }
            if let mergedFerro { d.settingFerro(below.id, mergedFerro, settings: mergedFerroSettings) }
            if let mergedCulture { d.settingCulture(below.id, mergedCulture) }
            if var live = d.liveStrokes {
                _ = live.delete(upper.id)
                _ = live.delete(below.id)
                d.liveStrokes = live
            }
        }))
        return describeLayer(merged)
    }

    /// Removes every pixel of a layer.
    public func clearLayer(_ layerId: String?) throws -> JSONObject {
        let l = try paintTarget(layerId, "clear")
        if wet.wetLayerIds().contains(l.id) {
            beginWetOp()
            try? wet.world?.removeLane(l.id)
        }
        let bounds = describeLayer(l).bounds
        commit("Clear layer", withPaintEvent(doc.with { d in
            d.layers = mapLayer(doc.layers, l.id) { $0.withSurface(emptySurface(4)) }
            d.removingThick([l.id])
            d.removingLight([l.id])
            d.removingFerro([l.id])
            d.removingFluor([l.id])
            d.removingThermo([l.id])
            d.removingChroma([l.id])
            d.removingPhosphor([l.id])
            d.removingMarbling([l.id])
            d.removingCultures([l.id])
            d.removingStickers([l.id])
            if var live = d.liveStrokes, live.get(l.id) != nil {
                live.set(l.id, [])
                d.liveStrokes = live
            }
        }, kind: "clear", layerId: l.id))
        return ["layerId": .string(l.id), "bounds": rectJSON(bounds)]
    }

    /**
     * Fills a layer across the canvas with a colour. With `grain` above 0 the fill follows the paper
     * grain (it catches the peaks, as pastel or charcoal rubbed across the sheet).
     */
    public func fillLayer(layerId: String? = nil, color colorIn: String? = nil, opacity opacityIn: Double? = nil, grain grainIn: Double? = nil, pressure pressureIn: Double? = nil, blend blendIn: String? = nil) throws -> JSONObject {
        try requireNoLiveGroup("filling")
        let target = try paintTarget(layerId, "fill")
        if doc.stickers?.get(target.id)?.isEmpty == false { throw PaintEditorError("Layer \"\(target.name)\" is a sticker layer; fill another layer (add_layer).") }
        if doc.liveStrokes?.get(target.id) != nil { throw PaintEditorError("Layer \"\(target.name)\" is a stroke layer (its pixels are drawn from its strokes); fill another layer (add_layer), or rasterize it first (rasterize_stroke_layer).") }
        dryLayersFirst([layerId ?? doc.activeLayerId ?? ""])
        let l = try paintTarget(layerId, "fill")
        let color = try colorIn.map { try parseColor(.string($0)) } ?? self.color
        let opacity = opacityIn ?? 1
        if !(opacity >= 0 && opacity <= 1) { throw PaintEditorError("opacity \(jsText(opacity)) is out of range; use 0..1.") }
        let grainAmount = grainIn ?? 0
        if !(grainAmount >= 0 && grainAmount <= 1) { throw PaintEditorError("grain \(jsText(grainAmount)) is out of range; use 0..1.") }
        let pressure = pressureIn ?? 0.5
        let blendName = blendIn ?? "normal"
        guard let blend = BlendMode(rawValue: blendName) else { throw PaintEditorError("Unknown blend mode \"\(blendName)\".") }
        let width = doc.canvas.width, height = doc.canvas.height
        let rect = RasterRect(x: 0, y: 0, width: width, height: height)
        let coverage = CoverageMap()
        let depth = grainAmount * doc.paper.depth
        let grain = fillGrain(depth, grainAmount)
        for (tx, ty) in tilesInRect(rect) {
            let r = RasterRect(x: tx * TILE, y: ty * TILE, width: Swift.min(TILE, width - tx * TILE), height: Swift.min(TILE, height - ty * TILE))
            var vals = [Float](repeating: 0, count: r.width * r.height)
            var k = 0
            for y in 0..<r.height {
                for x in 0..<r.width {
                    let px = Double(r.x + x) + 0.5, py = Double(r.y + y) + 0.5
                    vals[k] = grain != nil ? Float(grainCatch(grain!.at(px, py), grainDepthAt(grain!, depth, grainAmount, px, py), pressure)) : 1
                    k += 1
                }
            }
            coverage.accumulate(r, vals, 1)
        }
        let apply = StrokeApply(mode: .paint, color: rgbaOf(color), background: rgbaOf(doc.paper.color), opacity: opacity, blend: blend, lockTransparency: isLayerLocked(l.locks, .transparency), selection: nil, offset: l.pixelOffset)
        let surface = applyCoverage(l, coverage, rect, apply)
        let data: JSONObject = ["color": .string(color), "opacity": .number(opacity), "grain": .number(grainAmount), "pressure": .number(pressure), "blend": .string(blendName)]
        // A fill covers the paint, and its light with it.
        let lit = doc.light?.get(l.id)
        let fer = doc.ferro?.get(l.id)
        let ferSettings = doc.ferroSettings?.get(l.id)
        let fl = doc.fluor?.get(l.id)
        commit("Fill layer", withPaintEvent(withWetEvents(doc.with { d in
            d.layers = mapLayer(doc.layers, l.id) { $0.withSurface(surface) }
            if let lit { d.settingLight(l.id, scaleLight(lit, 1 - opacity)) }
            if let fl { d.settingFluor(l.id, scaleFluor(fl, 1 - opacity)) }
            if opacity >= 0.5 { d.removingThermo([l.id]) }
            if opacity >= 0.5 { d.removingChroma([l.id]) }
            if opacity >= 0.5 { d.removingPhosphor([l.id]) }
            if let fer { d.settingFerro(l.id, scaleFerro(fer, 1 - opacity), settings: ferSettings) }
        }), kind: "fill", layerId: l.id, data: data))
        return ["layerId": .string(l.id), "bounds": rect.json]
    }

    /**
     * Flood-fills one or more contiguous regions on a pixel layer (one undo step), sampling boundaries
     * from the layer itself (`reference: "layer"`), all visible layers (`"all"` / `"composite"`), or a
     * specific reference layer id. Closes line-art gaps up to `closeGap` px and expands/contracts by `expand` px.
     */
    public func fillRegion(
        x: Double? = nil,
        y: Double? = nil,
        points pointsIn: [FillRegionPoint]? = nil,
        layerId: String? = nil,
        reference: String? = nil,
        color colorIn: String? = nil,
        opacity opacityIn: Double? = nil,
        blend blendIn: String? = nil,
        blendMode blendModeIn: String? = nil,
        tolerance toleranceIn: Double? = nil,
        closeGap closeGapIn: Double? = nil,
        expand expandIn: Double? = nil,
        antialias antialiasIn: Bool? = nil,
        grain grainIn: Double? = nil,
        pressure pressureIn: Double? = nil,
        wet wetIn: Bool? = nil
    ) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before filling.") }
        try requireNoLiveGroup("filling")
        let fillTarget = try paintTarget(layerId, "fill")
        if doc.stickers?.get(fillTarget.id)?.isEmpty == false { throw PaintEditorError("Layer \"\(fillTarget.name)\" is a sticker layer; fill another layer (add_layer).") }
        if doc.liveStrokes?.get(fillTarget.id) != nil { throw PaintEditorError("Layer \"\(fillTarget.name)\" is a stroke layer (its pixels are drawn from its strokes); fill another layer (add_layer), or rasterize it first (rasterize_stroke_layer).") }

        let width = doc.canvas.width, height = doc.canvas.height
        var pts: [FillRegionPoint] = []
        if let pointsIn {
            if pointsIn.isEmpty {
                throw PaintEditorError("points is empty; give at least one {x, y} in document pixels.")
            }
            for (i, p) in pointsIn.enumerated() {
                if !p.x.isFinite || !p.y.isFinite {
                    throw PaintEditorError("points[\(i)] needs finite x and y in document pixels.")
                }
                pts.append(FillRegionPoint(x: p.x, y: p.y))
            }
        }
        if x != nil || y != nil {
            guard let xv = x, let yv = y, xv.isFinite, yv.isFinite else {
                throw PaintEditorError("x and y must be finite numbers in document pixels.")
            }
            if pointsIn == nil { pts.append(FillRegionPoint(x: xv, y: yv)) }
        }
        if pts.isEmpty {
            throw PaintEditorError("Pass x and y (or points) in document pixels to fill a region.")
        }
        for p in pts {
            let px = Int(JS.floor(p.x))
            let py = Int(JS.floor(p.y))
            if px < 0 || py < 0 || px >= width || py >= height {
                throw PaintEditorError("(\(jsText(p.x)), \(jsText(p.y))) is outside the \(width)×\(height) canvas.")
            }
        }

        let refSpec = reference ?? "layer"
        if refSpec != "layer" && refSpec != "all" && refSpec != "composite" {
            _ = try requireLayer(refSpec)
        }

        let color = try colorIn.map { try parseColor(.string($0)) } ?? self.color
        let opacity = opacityIn ?? 1
        if !(opacity.isFinite && opacity >= 0 && opacity <= 1) { throw PaintEditorError("opacity \(jsText(opacity)) is out of range; use 0..1.") }
        let blendName = blendIn ?? blendModeIn ?? "normal"
        guard let blend = BlendMode(rawValue: blendName) else { throw PaintEditorError("Unknown blend mode \"\(blendName)\".") }
        let tolerance = toleranceIn ?? 32
        if !(tolerance.isFinite && tolerance >= 0 && tolerance <= 255) { throw PaintEditorError("tolerance \(jsText(tolerance)) is out of range; use 0..255.") }
        let closeGap = closeGapIn ?? 0
        if !(closeGap.isFinite && closeGap >= 0 && closeGap <= 32) { throw PaintEditorError("closeGap \(jsText(closeGap)) is out of range; use 0..32 px.") }
        let expand = expandIn ?? 0
        if !(expand.isFinite && expand >= -16 && expand <= 16) { throw PaintEditorError("expand \(jsText(expand)) is out of range; use -16..16 px.") }
        let antialias = antialiasIn ?? true
        let grainAmount = grainIn ?? 0
        if !(grainAmount.isFinite && grainAmount >= 0 && grainAmount <= 1) { throw PaintEditorError("grain \(jsText(grainAmount)) is out of range; use 0..1.") }
        let pressure = pressureIn ?? 0.5
        if !(pressure.isFinite && pressure >= 0 && pressure <= 1) { throw PaintEditorError("pressure \(jsText(pressure)) is out of range; use 0..1.") }
        let isWet = wetIn == true
        if isWet && previewing { throw PaintEditorError("Wet paint can't be previewed; suggest a dry fill instead.") }
        if isWet && !wet.wetLayerIds().contains(fillTarget.id) && wet.wetLayerIds().count >= MAX_WET_LANES {
            throw PaintEditorError("At most \(MAX_WET_LANES) layers can hold wet paint at once; dry one first (dry_paint).")
        }

        let refPixels: [UInt8]
        if refSpec == "layer" {
            refPixels = compositePixels(paper: false, layerIds: [fillTarget.id], wet: "display").data
        } else if refSpec == "all" || refSpec == "composite" {
            refPixels = compositePixels(paper: false, wet: "display").data
        } else {
            refPixels = compositePixels(paper: false, layerIds: [refSpec], wet: "display").data
        }

        let filled = fillRegionMask(refPixels, width, height, FillRegionMaskOptions(
            points: pts,
            tolerance: tolerance,
            closeGap: closeGap,
            expand: expand,
            antialias: antialias
        ))

        func regionsJSON(_ list: [FillRegionSummary]) -> JSONValue {
            .array(list.map { r in
                [
                    "point": pointJSON(r.point.x, r.point.y),
                    "bounds": rectJSON(r.bounds),
                    "pixelCount": .number(Double(r.pixelCount)),
                    "leaked": .bool(r.leaked),
                ]
            })
        }

        var eventData: JSONObject = [
            "points": .array(pts.map { pointJSON($0.x, $0.y) }),
            "reference": .string(refSpec),
            "color": .string(color),
            "opacity": .number(opacity),
            "blend": .string(blendName),
            "tolerance": .number(tolerance),
            "closeGap": .number(closeGap),
            "expand": .number(expand),
            "antialias": .bool(antialias),
            "grain": .number(grainAmount),
            "pressure": .number(pressure),
        ]
        if isWet { eventData["wet"] = .bool(true) }

        guard let rect = filled.bounds, filled.pixelCount > 0 else {
            var out: JSONObject = [
                "layerId": .string(fillTarget.id),
                "bounds": .null,
                "pixelCount": .number(0),
                "leaked": .bool(false),
                "regions": regionsJSON(filled.regions),
            ]
            if isWet { out["wet"] = .bool(wet.isWet(fillTarget.id)) }
            return out
        }

        let depth = grainAmount * doc.paper.depth
        let grain = fillGrain(depth, grainAmount)

        if isWet {
            let before = doc
            beginWetOp()
            let world = try moveIntoCanvasSpace(fillTarget)
            let c8 = hexToRgb8(color)
            let medium = WetMedium(world, fillTarget.id, WetMedium.Options(
                water: 0.9 * Swift.max(0.25, opacity),
                mass: PIGMENT_UNIT * 2.5 * opacity,
                body: 0,
                light: 0
            ))
            var subCov = [Float](repeating: 0, count: rect.width * rect.height)
            var k = 0
            for yy in 0..<rect.height {
                let py = rect.y + yy
                let row = py * width
                for xx in 0..<rect.width {
                    let px = rect.x + xx
                    var v = Double(filled.mask[row + px])
                    if v > 0, let grain { v *= grainCatch(grain.at(Double(px) + 0.5, Double(py) + 0.5), grainDepthAt(grain, depth, grainAmount, Double(px) + 0.5, Double(py) + 0.5), pressure) }
                    subCov[k] = Float(JS.round(v * 4096) / 4096)
                    k += 1
                }
            }
            try medium.deposit(rect, subCov, 1, [Double(c8[0]) / 255, Double(c8[1]) / 255, Double(c8[2]) / 255])
            if wet.instantDry {
                _ = try? wet.dry(fillTarget.id)
                logWet("dry", layerId: fillTarget.id)
            } else {
                wet.syncDisplays()
            }
            let afterLayer = getLayer(fillTarget.id)!
            commit("Fill region", withPaintEvent(withWetEvents(doc.with { d in
                d.layers = mapLayer(doc.layers, fillTarget.id) { _ in afterLayer }
            }), kind: "fill-region", layerId: fillTarget.id, data: eventData), before: before)
            return [
                "layerId": .string(fillTarget.id),
                "bounds": rect.json,
                "pixelCount": .number(Double(filled.pixelCount)),
                "leaked": .bool(filled.leaked),
                "regions": regionsJSON(filled.regions),
                "wet": .bool(wet.isWet(fillTarget.id)),
            ]
        }

        dryLayersFirst([fillTarget.id])
        let l = try paintTarget(layerId, "fill")
        let coverage = CoverageMap()
        var vals = [Float](repeating: 0, count: rect.width * rect.height)
        var k = 0
        for yy in 0..<rect.height {
            let py = rect.y + yy
            let row = py * width
            for xx in 0..<rect.width {
                let px = rect.x + xx
                var v = Double(filled.mask[row + px])
                if v > 0, let grain { v *= grainCatch(grain.at(Double(px) + 0.5, Double(py) + 0.5), grainDepthAt(grain, depth, grainAmount, Double(px) + 0.5, Double(py) + 0.5), pressure) }
                vals[k] = Float(v)
                k += 1
            }
        }
        coverage.accumulate(rect, vals, 1)
        let apply = StrokeApply(mode: .paint, color: rgbaOf(color), background: rgbaOf(doc.paper.color), opacity: opacity, blend: blend, lockTransparency: isLayerLocked(l.locks, .transparency), selection: nil, offset: l.pixelOffset)
        let surface = applyCoverage(l, coverage, rect, apply)
        commit("Fill region", withPaintEvent(withWetEvents(doc.with { d in
            d.layers = mapLayer(doc.layers, l.id) { $0.withSurface(surface) }
        }), kind: "fill-region", layerId: l.id, data: eventData))
        return [
            "layerId": .string(l.id),
            "bounds": rect.json,
            "pixelCount": .number(Double(filled.pixelCount)),
            "leaked": .bool(filled.leaked),
            "regions": regionsJSON(filled.regions),
        ]
    }

    /**
     * Finds enclosed unfilled regions from a reference layer or the visible composite (without paper),
     * closing line-art gaps up to `closeGap` px and returning each region's interior seed `point`,
     * `centroid`, `bounds`, `pixelCount`, and `touchesEdge` flag.
     */
    public func findUnfilledRegions(
        layerId: String? = nil,
        reference: String? = nil,
        tolerance toleranceIn: Double? = nil,
        closeGap closeGapIn: Double? = nil,
        minArea minAreaIn: Int? = nil,
        includeEdge includeEdgeIn: Bool? = nil,
        maxRegions maxRegionsIn: Int? = nil
    ) throws -> JSONObject {
        if let layerId {
            let l = try requireLayer(layerId)
            if !l.isPixel { throw PaintEditorError("Layer \"\(l.name)\" is a group; pass a pixel layer inside it.") }
        }
        let refSpec = reference ?? "all"
        if refSpec != "layer" && refSpec != "all" && refSpec != "composite" {
            _ = try requireLayer(refSpec)
        }
        let tolerance = toleranceIn ?? 32
        if !(tolerance.isFinite && tolerance >= 0 && tolerance <= 255) { throw PaintEditorError("tolerance \(jsText(tolerance)) is out of range; use 0..255.") }
        let closeGap = closeGapIn ?? 0
        if !(closeGap.isFinite && closeGap >= 0 && closeGap <= 32) { throw PaintEditorError("closeGap \(jsText(closeGap)) is out of range; use 0..32 px.") }
        let minArea = minAreaIn ?? 16
        if !(minArea >= 1 && minArea <= 10_000_000) { throw PaintEditorError("minArea \(minArea) is out of range; use a whole number of pixels, 1 or more.") }
        let maxRegions = maxRegionsIn ?? 100
        if !(maxRegions >= 1 && maxRegions <= 1000) { throw PaintEditorError("maxRegions \(maxRegions) is out of range; use 1..1000.") }
        let includeEdge = includeEdgeIn ?? false

        let width = doc.canvas.width, height = doc.canvas.height
        let refPixels: [UInt8]
        if refSpec == "all" || refSpec == "composite" {
            refPixels = compositePixels(paper: false, wet: "display").data
        } else if refSpec == "layer" {
            guard let targetId = layerId ?? doc.activeLayerId else {
                throw PaintEditorError("There is no active layer; pass layerId or reference.")
            }
            refPixels = compositePixels(paper: false, layerIds: [targetId], wet: "display").data
        } else {
            refPixels = compositePixels(paper: false, layerIds: [refSpec], wet: "display").data
        }

        let targetPixels: [UInt8]?
        if let layerId, layerId != refSpec, refSpec != "layer" {
            targetPixels = compositePixels(paper: false, layerIds: [layerId], wet: "display").data
        } else {
            targetPixels = nil
        }

        let regions = findUnfilledRegionsMask(refPixels, width, height, FindUnfilledRegionsMaskOptions(
            target: targetPixels,
            tolerance: tolerance,
            closeGap: closeGap,
            minArea: minArea,
            includeEdge: includeEdge,
            maxRegions: maxRegions
        ))
        return [
            "regions": .array(regions.map { r in
                [
                    "point": pointJSON(Double(r.point.x), Double(r.point.y)),
                    "centroid": pointJSON(Double(r.centroid.x), Double(r.centroid.y)),
                    "bounds": r.bounds.json,
                    "pixelCount": .number(Double(r.pixelCount)),
                    "touchesEdge": .bool(r.touchesEdge),
                ]
            })
        ]
    }

    func applyCoverage(_ l: PaintLayer, _ coverage: CoverageMap, _ rect: RasterRect, _ apply: StrokeApply) -> TiledSurface {
        let base = l.pixelSurface
        var tiles = base.tiles
        let off = l.pixelOffset
        for (tx, ty) in tilesInRect(RasterRect(x: rect.x - off.x, y: rect.y - off.y, width: rect.width, height: rect.height)) {
            let key = tileKey(tx, ty)
            let src = base.tiles.get(key)?.data ?? [UInt8](repeating: 0, count: TILE * TILE * 4)
            if let tile = finishTile(applyStrokeToTile(coverage, src, 4, tx, ty, apply), 4, 0) { tiles.set(key, tile) } else { _ = tiles.delete(key) }
        }
        return TiledSurface(channels: 4, tiles: tiles, defaultValue: 0)
    }

    // MARK: - Brushes

    /**
     * A thumbnail of a brush: a test stroke on the current paper, as TypeScript's `brushThumbnail`. The
     * active brush (the default) is drawn as it is now, unsaved edits included; another is drawn from
     * the library. `color` (hex) defaults to the paint colour. Returns straight-alpha RGBA.
     */
    public func brushThumbnail(_ id: String? = nil, width: Int? = nil, height: Int? = nil, color: String? = nil) throws -> (width: Int, height: Int, data: [UInt8]) {
        let b = id == nil || id == brush.id ? brush : try requireEntry(id!).brush
        return try renderBrushThumbnail(b, paper: doc.paper, width: width, height: height, color: color ?? self.color, stampArt: stampArt)
    }

    /**
     * The active brush's preview stroke as a job that can run off the main thread: the brush, paper,
     * colour and the image art its tip and grain use are taken now, so later edits don't reach a job
     * already running. The brush editor runs one after each edit (#1110).
     */
    public func brushPreviewJob(width: Int? = nil, height: Int? = nil, color: String? = nil) -> @Sendable () throws -> (width: Int, height: Int, data: [UInt8]) {
        let b = brush, paper = doc.paper, colour = color ?? self.color
        var refs = [b.stamp, b.tipGrain?.source].compactMap { $0 }
        refs += (brushSpec.path("tip.stamps")?.arrayValue ?? []).compactMap(\.stringValue)
        if let g = brushSpec.path("tip.grain.source")?.stringValue { refs.append(g) }
        let lookup = stampArt
        var art: [String: StampArt] = [:]
        for ref in refs where art[ref] == nil { if let a = lookup(ref) { art[ref] = a } }
        let snapshot = art
        return { try renderBrushThumbnail(b, paper: paper, width: width, height: height, color: colour, stampArt: { snapshot[$0] }) }
    }

    func findEntry(_ id: String) -> LibraryBrush? { brushEntries.first { $0.brush.id == id } }

    func requireEntry(_ id: String) throws -> LibraryBrush {
        guard let e = findEntry(id) else { throw PaintEditorError("Unknown brush \"\(id)\". \(closestIds(id, brushEntries.map(\.brush.id)))Call list_brush_presets for the ids.") }
        return e
    }

    /// Reads the library again (after a change anywhere it is shared).
    func refreshBrushes() {
        brushSources.set(brushLibrary.listSources())
        brushEntries = brushLibrary.list().map { libraryBrush($0.brush, $0.builtin) }
    }

    /// A library brush by id, as the engine paints it (nil when unknown).
    public func getBrush(_ id: String) -> PaintBrush? { findEntry(id).map { renormalized($0.brush) } }

    /// A library brush by id as stored (its facets), or without an id the active brush as edited.
    public func getBrushSpec(_ id: String? = nil) -> Brush? { id == nil ? brushSpec : findEntry(id!)?.spec }

    /**
     * Makes `spec` (a whole facet brush, as the brush editor edits it) the active brush, keeping the
     * active brush's id. Editor state, not an undo step. Returns it as the engine paints it, its
     * facets, and what was clamped or dropped.
     */
    public func setBrushSpec(_ spec: Brush) throws -> (brush: PaintBrush, spec: Brush, problems: [String]) {
        var problems: [String] = []
        let next = try readBrushSpec(spec, &problems)
        try useBrush(resolveBrush(next), next, false)
        return (brush, brushSpec, problems)
    }

    /// `spec` normalised with the active brush's id; gradient paint is checked strictly.
    @inline(never)
    func readBrushSpec(_ spec: Brush, _ problems: inout [String]) throws -> Brush {
        if let paint = spec.path("colour.default"), paint.objectValue?["type"] == "gradient" { _ = try readStrokePaint(paint) }
        var raw = spec
        raw["id"] = .string(brush.id)
        do { return try normalizeBrushSpec(.object(raw), &problems) } catch { throw PaintEditorError(error.localizedDescription) }
    }

    /**
     * Chooses the active brush (`id`) and / or lays a facet patch over it. Editor state, not an
     * undo step. Returns the active brush as the engine paints it, its facets, and what was clamped.
     */
    public func setBrushFacets(_ patch: JSONObject = [:], id: String? = nil, unset: [String] = []) throws -> (brush: PaintBrush, spec: Brush, problems: [String]) {
        let entry = try id.map { try requireEntry($0) }
        let unchanged = patch.isEmpty && unset.isEmpty
        var problems: [String] = []
        var base = entry?.spec ?? brushSpec
        for k in unset { base[k] = nil }
        let spec = try readBrushPatch(base, patch, &problems)
        if entry != nil || patch.path("colour.default") != nil { takeBrushColour(spec) }
        try useBrush(unchanged && entry != nil ? entry!.brush : resolveBrush(spec), spec, unchanged && entry?.builtin == true)
        return (brush, brushSpec, problems)
    }

    /// The engine settings a facet patch changes on a brush (`from`: a library brush id; default the active brush).
    public func brushChanges(_ patch: JSONObject, from: String? = nil) throws -> JSONObject {
        let entry = try from.map { try requireEntry($0) }
        let base = entry?.brush ?? brush
        let spec = entry?.spec ?? brushSpec
        var problems: [String] = []
        return engineChanges(base, resolveBrush(try readBrushPatch(spec, patch, &problems)))
    }

    /// The engine settings a facet patch changes on a brush as painted (a stroke's brush).
    public func brushChanges(_ patch: JSONObject, fromBrush: PaintBrush) throws -> JSONObject {
        let base = renormalized(fromBrush)
        var problems: [String] = []
        return engineChanges(base, resolveBrush(try readBrushPatch(migrateBrushV1(base), patch, &problems)))
    }

    func readBrushPatch(_ base: Brush, _ patch: JSONObject, _ problems: inout [String]) throws -> Brush {
        var rest = patch.without("id", "name")
        if let paint = rest.path("colour.default"), paint.objectValue?["type"] == "gradient" { _ = try readStrokePaint(paint) }
        if let name = patch["name"] { rest["name"] = name }
        do { return try normalizeBrushSpec(.object(mergeBrushPatch(base, rest)), &problems) } catch { throw PaintEditorError(error.localizedDescription) }
    }

    func useBrush(_ nextIn: PaintBrush, _ spec: Brush, _ builtin: Bool) throws {
        var next = renormalized(nextIn)
        if let refusal = mutationBrushRefusal(next) { throw PaintEditorError(refusal) }
        next.builtin = builtin ? true : nil
        brush = next
        var s = spec
        s["id"] = .string(next.id)
        s["name"] = .string(next.name)
        brushSpec = s
        let refs = brushStickerRefs(next)
        if !refs.isEmpty { try? prepareStickers(refs) }
    }

    /**
     * The host's colour scheme: a paint colour that came from a brush's light / dark default (or a
     * light / dark `setColor`) resolves to the new side, and dual-colour paint shows in it (stroke
     * layers redrawn from their strokes, pixel layers replayed from the stroke log). Only the view
     * changes: the document, history and saved file don't.
     */
    public func setColorScheme(_ scheme: String) {
        let next = scheme == "dark" ? "dark" : "light"
        if next == colorScheme { return }
        colorScheme = next
        // `this.brushColour ? brushColourHex(...)`: the TS core resolves it whether or not the colour is locked.
        if let d = brushColour, let hex = brushColourHex(d, colorScheme) {
            color = hex
        }
        let refs = brushStickerRefs(brush)
        if !refs.isEmpty { try? prepareStickers(refs) }
        emit()
    }

    // MARK: - Colour

    /// After the user chooses a brush: its solid default colour becomes the paint colour, unless the colour is locked.
    func takeBrushColour(_ spec: Brush) {
        if colorLocked { return }
        guard let d = spec.path("colour.default"), let hex = brushColourHex(d, colorScheme) else { return }
        color = hex
        gradient = nil
        clearEffectPaint()
        brushColour = d
    }

    public func setColorLocked(_ locked: Bool) { colorLocked = locked }

    /// Sets the paint colour (and goes back to one colour from gradient paint).
    public func setColor(_ c: String) throws -> String {
        try setColorValue(.string(c))
    }

    /**
     * Sets the paint colour to a light / dark pair: it paints the colour scheme's side, follows
     * `setColorScheme`, and is recorded with each stroke painted in it. Returns the colour as #rrggbb.
     */
    @discardableResult
    public func setColor(dual: PaintDualColor) throws -> String {
        try setColorValue(dual.json)
    }

    /// `setColor(color: ColorValue)`: #rrggbb (or another CSS colour), or `{ light, dark }` with a colour each.
    @discardableResult
    func setColorValue(_ value: JSONValue) throws -> String {
        let isString = value.stringValue != nil
        let dual = isString ? nil : dualHex(value)
        if !isString && dual == nil { throw PaintEditorError("color \(value.stringified()) is not a colour; use #rrggbb, or { light, dark } with a colour each.") }
        if let dual { color = colorScheme == "dark" ? dual.dark : dual.light } else { color = try parseColor(value) }
        brushColour = dual?.json
        gradient = nil
        clearEffectPaint()
        return color
    }

    public func setSecondaryColor(_ c: String) throws -> String {
        secondaryColor = try parseColor(.string(c))
        return secondaryColor
    }

    /// What strokes paint with: one colour or gradient paint. Not an undo step.
    public func setPaint(_ raw: JSONValue) throws -> PaintSource {
        let p = try readStrokePaint(raw)
        switch p {
        case .color(let c): _ = try setColor(c)
        case .gradient(let g):
            gradient = g
            clearEffectPaint()
        }
        return p
    }

    /// The editor's paint: the gradient, or the one colour.
    public var paint: PaintSource { gradient.map { .gradient($0) } ?? .color(color) }

    func readStrokePaint(_ raw: JSONValue) throws -> PaintSource {
        do { return try parsePaintSource(raw) } catch let e as PaintSourceError { throw PaintEditorError(e.message) }
    }

    /// The gradient a stroke paints (resolved against its colours), or nil for one colour.
    func strokeGradient(_ i: PaintStrokeInit, _ brush: PaintBrush, _ color: String) throws -> PaintGradientSource? {
        if !brushTakesPaint(brush) { return nil }
        var g: PaintGradientSource? = nil
        if let p = i.paint {
            if isPaintEffectPaint(p) { return nil }
            if case .gradient(let gg) = try readStrokePaint(p) { g = gg }
        } else {
            g = brush.paint ?? (i.color == nil ? gradient : nil)
        }
        return g.map { resolvePaintGradient($0, paint: color, secondary: secondaryColor) }
    }

    /// The colour at a document pixel: of the composite or of one layer.
    public func pickColor(_ x: Double, _ y: Double, layerId: String? = nil, paper: Bool? = nil) throws -> JSONObject {
        let width = doc.canvas.width, height = doc.canvas.height
        let px = JS.floor(x), py = JS.floor(y)
        if !(px >= 0 && py >= 0 && px < Double(width) && py < Double(height)) { throw PaintEditorError("(\(jsText(x)), \(jsText(y))) is outside the \(width)×\(height) canvas.") }
        if let layerId {
            let l = try requireLayer(layerId)
            if !l.isPixel { throw PaintEditorError("Layer \"\(l.name)\" is a group; pick from a pixel layer or the composite.") }
            let p = readPixel(l.pixelSurface, Int(px) - l.pixelOffset.x, Int(py) - l.pixelOffset.y)
            return ["color": .string(rgbToHex(Double(p[0]), Double(p[1]), Double(p[2]))), "alpha": .number(round3(Double(p[3]) / 255))]
        }
        let d = createPaintCompositor().composite(renderLayers(paper: paper), RasterRect(x: Int(px), y: Int(py), width: 1, height: 1), sources())
        return ["color": .string(rgbToHex(Double(d[0]), Double(d[1]), Double(d[2]))), "alpha": .number(round3(Double(d[3]) / 255))]
    }

    /// Fills the Mixer Brush reservoir with a colour (default the editor colour).
    public func loadMixerBrush(_ c: String? = nil) throws -> MixerLoad {
        let rgb = hexToRgb8(try c.map { try parseColor(.string($0)) } ?? color)
        mixerLoad = loadMixer(mixerLoad, rgb.map { Double($0) / 255 })
        return mixerLoad
    }

    /// Empties the pickup well (and with `emptyReservoir` the loaded paint too).
    public func cleanMixerBrush(_ emptyReservoir: Bool = false) -> MixerLoad {
        mixerLoad = emptyReservoir ? EMPTY_MIXER_LOAD : cleanMixer(mixerLoad)
        return mixerLoad
    }

    // MARK: - View and hand

    public func setView(zoom: Double? = nil, rotation: Double? = nil, mirror: Bool? = nil, pan: (Double, Double)? = nil) -> PaintView {
        if let zoom, zoom.isFinite { view.zoom = Swift.min(MAX_ZOOM, Swift.max(MIN_ZOOM, zoom)) }
        if let pan { view.panX = pan.0; view.panY = pan.1 }
        if let rotation { view.rotation = normalizeRotation(rotation) }
        if let mirror { view.mirror = mirror }
        return view
    }

    public func resetView() -> PaintView {
        view = PaintView()
        return view
    }

    public func setHand(_ h: String) throws -> String {
        if h != "left" && h != "right" { throw PaintEditorError("hand is \(JSONValue.string(h).stringified()); use \"left\" or \"right\".") }
        hand = h
        return h
    }

    // MARK: - Strokes

    func strokeBrush(_ i: PaintStrokeInit) throws -> PaintBrush {
        var b = try i.brushId.map { try requireEntry($0).brush } ?? brush
        if var fixed = i.fixedBrush {
            // A recorded brush (a replay) keeps its own id unless brushId names another.
            if i.brushId != nil || !isBrushId(fixed.id) { fixed.id = b.id }
            fixed.builtin = nil
            return fixed
        }
        if let changes = i.brush {
            var raw = changes
            raw["id"] = .string(b.id)
            b = normalizePaintBrush(raw, b)
        }
        return b
    }

    /// After a stroke: a Mixer Brush that loads colour keeps its whole load; any other dirty brush keeps only the paint it carries.
    func keepLoad(_ brush: PaintBrush, _ load: MixerLoad) {
        if brush.engine == "mixer" && brush.loadsColor { mixerLoad = load } else if brush.behavior.dirty { mixerLoad = MixerLoad(reservoir: mixerLoad.reservoir, amount: mixerLoad.amount, pickup: load.pickup) }
    }

    /// A brush with its own colour (`colour.own`): that colour now; else nil.
    func ownColour(_ brushId: String?) -> String? {
        let spec = brushId.map { findEntry($0)?.spec } ?? brushSpec
        guard let s = spec, s.path("colour.own") == .bool(true), let d = s.path("colour.default") else { return nil }
        return brushColourHex(d, colorScheme)
    }

    /// A wet stroke's film buffer (iridescence, glitter, flock), when its brush lays or keeps any. Out of `sessionFor`, whose frame must stay small (512 KB conformance stack).
    @inline(never) private func wetFilmBuffer(_ d: PaintDocumentState, _ id: String, _ brush: PaintBrush, _ mask: PaintSelection?) -> FilmBuffer? {
        let need = ((brush.iridescence != nil || brush.glitter != nil) && (brush.wet.tool == "paint" || (brush.wet.tool == "vortex" && brushVortex(brush).ink > 0))) || (brush.flock != nil && brush.wet.tool == "paint")
        let ch = d.thick?.get(id)
        // A blot lifts the film and flocked pile that wet strokes laid, as it lifts the wet paint.
        let blotsFilm = brush.wet.tool == "blot" && ((ch?.film.tiles.isEmpty == false) || (ch?.flock?.tiles.isEmpty == false))
        guard need || blotsFilm else { return nil }
        return FilmBuffer(ch?.film ?? emptySurface(4, 0), LayerOffset(x: 0, y: 0), mask, ch?.flock)
    }

    /// A dry stroke's film, flock, puff and wax inputs from the layer's thick channels `ch`. Out of `sessionFor`, whose frame must stay small (512 KB conformance stack).
    @inline(never) private func addFilmInputs(_ i: inout StrokeSessionInit, _ ch: ThickChannels?, _ brush: PaintBrush) {
        let existingFilm = ch?.film
        let existingFlock = ch?.flock
        let erasesFilm = brush.engine == "eraser" && ((existingFilm != nil && !existingFilm!.tiles.isEmpty) || (existingFlock != nil && !existingFlock!.tiles.isEmpty))
        if brush.iridescence != nil || brush.glitter != nil || brush.flock != nil || erasesFilm {
            i.film = existingFilm ?? emptySurface(4, 0)
            // Flocked velvet rides with the film buffer.
            i.flock = existingFlock
        }
        // The eraser takes unpuffed puff paint away with the paint.
        if brush.engine == "eraser", let puff = ch?.puff { i.puff = puff }
        // And encaustic wax.
        if brush.engine == "eraser", let wax = ch?.wax { i.wax = wax }
    }

    /// `sessionFor`'s scraper set-up (the layers it cuts and its driver). Out of `sessionFor`, whose frame must stay small (512 KB conformance stack).
    @inline(never) private func scraperSessionDriver(_ d: PaintDocumentState, _ i: inout PaintStrokeInit, _ layer: inout PaintLayer, _ brush: PaintBrush) throws -> ScraperStrokeDriver {
        let (scrapeLayers, stoppedAtLocked) = i.scrapeLayerIds.map { (scrapeLayersByIds(d, $0), nil) } ?? collectScrapeableLayers(d)
        let wetIds = wet.wetLayerIds()
        let wetLayerId = scrapeLayers.first(where: { wetIds.contains($0.id) })?.id ?? (wetIds.contains(layer.id) ? layer.id : nil)
        if let wetLayerId {
            let w = findLayer(d.layers, wetLayerId)?.layer
            throw PaintEditorError("Layer \"\(w?.name ?? wetLayerId)\" holds wet paint; dry it first (dry_paint) before scraping.")
        }
        if scrapeLayers.isEmpty {
            if let locked = stoppedAtLocked {
                throw PaintEditorError("Layer \"\(locked.name)\" is locked; unlock it (update_layer locks) before scraping.")
            }
            throw PaintEditorError("There are no visible unlocked pixel layers to scrape.")
        }
        layer = scrapeLayers[0]
        let scrapeMask = i.maskStencils.map { stencilSelection($0) } ?? (i.stencils != false ? stencilSelection() : nil)
        let seedSc = i.seed ?? Int(PixerateRandom.mix32(UInt32(truncatingIfNeeded: seedCounter &* 0x9E37_79B1)) & 0x7FFF_FFFF)
        let copiesSc = (i.copies ?? strokeCopies()).filter { m in m.enumerated().contains { $0.element != IDENTITY_AFFINE[$0.offset] } }
        let perspectiveSc = guides.perspective
        let snapperSc = i.snapToPerspective == true && perspectiveSc.enabled && perspectiveSc.snap ? PerspectiveSnapper(perspectiveSc) : nil
        let useStencilsSc = i.stencils != false
        let stencilSnapperSc = useStencilsSc && guides.stencils.contains(where: { $0.enabled && $0.mode == "guide" }) ? StencilSnapper(guides.stencils) : nil
        var filterSc: ((PenPoint) -> PenPoint)? = nil
        if snapperSc != nil || stencilSnapperSc != nil {
            filterSc = { p in
                let q = snapperSc?.snap(p) ?? p
                return stencilSnapperSc?.snap(q) ?? q
            }
        }
        if useStencilsSc, let warp = surfaceWarpFilter() {
            let snap = filterSc
            filterSc = { p in warp(snap?(p) ?? p) }
        }
        let driver = ScraperStrokeDriver(
            ScraperStrokeInit(
                brush: brush,
                seed: seedSc,
                copies: ([IDENTITY_AFFINE] + copiesSc).map(affineCopy),
                selection: scrapeMask,
                inputFilter: filterSc
            ),
            scrapeLayers: scrapeLayers,
            thickMap: d.thick
        )
        i.seed = seedSc
        return driver
    }

    /// `sessionFor`'s wet set-up (the lane, and the driver that paints it). Out of `sessionFor`, whose frame must stay small (512 KB conformance stack).
    @inline(never) private func wetSessionDriver(_ d: PaintDocumentState, _ i: inout PaintStrokeInit, _ layer: inout PaintLayer, _ brush: PaintBrush, _ effect: (source: PaintEffectPaint, pixels: EffectPaintPixels)?) throws -> (driver: WetStrokeDriver, surface: () -> TiledSurface) {
        // A preview is rolled back, and the wet simulation can't be: refuse before it is touched.
        if previewing { throw PaintEditorError("Wet paint can't be previewed; the \(brush.name) brush paints wet media. Suggest it with a dry brush.") }
        if !wet.wetLayerIds().contains(layer.id) && wet.wetLayerIds().count >= MAX_WET_LANES {
            throw PaintEditorError("At most \(MAX_WET_LANES) layers can hold wet paint at once; dry one first (dry_paint).")
        }
        if layer.pixelOffset.x != 0 || layer.pixelOffset.y != 0 {
            // The wet simulation works in canvas space: move the pixels into it (same picture, not an undo step).
            let dx = Double(layer.pixelOffset.x), dy = Double(layer.pixelOffset.y)
            let moved = layer.withSurface(translateSurface(layer.pixelSurface, dx, dy), offset: LayerOffset(x: 0, y: 0))
            doc = doc.with { o in
                o.layers = mapLayer(doc.layers, moved.id) { _ in moved }
                if let ch = doc.thick?.get(moved.id) {
                    var t = doc.thick!
                    t.set(moved.id, ThickChannels(height: translateSurface(ch.height, dx, dy), material: translateSurface(ch.material, dx, dy), film: translateSurface(ch.film, dx, dy), puff: ch.puff.map { translateSurface($0, dx, dy) }, puffStyle: ch.puffStyle.map { translateSurface($0, dx, dy) }, wax: ch.wax.map { translateSurface($0, dx, dy) }, flock: ch.flock.map { translateSurface($0, dx, dy) }, reflection: ch.reflection.map { translateSurface($0, dx, dy) }, sculpt: ch.sculpt.map { translateSurface($0, dx, dy) }, refraction: ch.refraction.map { translateSurface($0, dx, dy) }))
                    o.thick = t
                }
                if let c = doc.cultures?.get(moved.id) {
                    o.settingCulture(moved.id, translateLayerCulture(c, dx, dy, doc.canvas.width, doc.canvas.height))
                }
            }
            layer = moved
        }
        beginWetOp()
        let world = try wet.ensureLane(layer.id, brush.wet.medium)
        let id = layer.id
        let wetColor = try i.color.map { try parseColor(.string($0)) } ?? (ownColour(i.brushId) ?? self.color)
        let c8 = hexToRgb8(wetColor)
        let rgb = [Double(c8[0]) / 255, Double(c8[1]) / 255, Double(c8[2]) / 255]
        let wetGradient = effect != nil ? nil : try strokeGradient(i, brush, wetColor)
        let load = i.load ?? brushLoadForStroke(brush, mixerLoad, rgb)
        let seedW = i.seed ?? Int(PixerateRandom.mix32(UInt32(truncatingIfNeeded: seedCounter &* 0x9E37_79B1)) & 0x7FFF_FFFF)
        let copiesW = strokeCopySet(d, i, brush).engine
        let wetMask = i.maskStencils.map { stencilSelection($0) } ?? (i.stencils != false ? stencilSelection() : nil)
        let wetFilm = wetFilmBuffer(d, id, brush, wetMask)
        let driver = WetStrokeDriver(WetStrokeInit(
            world: world, laneId: id, brush: brush, color: rgb, load: load, grain: paperGrain(d.paper), paperDepth: d.paper.depth, paperColor: hexToRgb8(d.paper.color),
            seed: seedW, copies: copiesW, mask: i.maskStencils.map { stencilSelection($0) } ?? (i.stencils != false ? stencilSelection() : nil),
            paint: wetGradient, effect: effect?.pixels, film: wetFilm, speed: wet.speed
        ))
        i.seed = seedW
        i.load = load
        return (driver, { (try? world.displayGpu(id).surface) ?? emptySurface(4) })
    }

    func sessionFor(_ d: PaintDocumentState, _ iIn: PaintStrokeInit) throws -> PaintStrokeSession {
        var i = iIn
        // A light / dark pair paints the scheme's side and is recorded with the stroke.
        var dualColor: PaintDualColor? = nil
        if let given = i.dualColor {
            dualColor = dualHex(given.json)
            if dualColor == nil { throw PaintEditorError("color \(given.json.stringified()) is not a colour; use #rrggbb, or { light, dark } with a colour each.") }
        }
        let scheme = paintScheme ?? colorScheme
        if let dual = dualColor { i.color = dual.side(scheme) }
        if let p = i.paint, !isPaintEffectPaint(p) {
            switch try readStrokePaint(p) {
            case .color(let c):
                i.color = c
                i.paint = nil
                dualColor = nil
            case .gradient: break
            }
        }
        guard let id = i.layerId ?? d.activeLayerId else { throw PaintEditorError("There is no active layer to paint on; add one with add_layer.") }
        guard let loc = findLayer(d.layers, id) else { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
        var layer = loc.layer
        if !layer.isPixel { throw PaintEditorError("Layer \"\(layer.name)\" is a group; paint on a pixel layer inside it.") }
        var brush = try strokeBrush(i)
        if brush.time != nil {
            // Time paint (#829) blends in earlier pixels: wet paint keeps moving, and a stroke layer is redrawn from its strokes.
            if wet.isWet(layer.id) { throw PaintEditorError("Layer \"\(layer.name)\" has wet paint; time paint can't reach under it. Dry it first (dry_paint).") }
            if d.liveStrokes?.get(layer.id) != nil { throw PaintEditorError("Layer \"\(layer.name)\" is a stroke layer; time paint works on pixel layers. Undo strokes instead, or paint on a pixel layer.") }
        }
        if brush.marbling != nil {
            // The stroke lays nothing: its path becomes drops or drags in the bath when it ends.
            var b = brush
            b.engine = "portal"
            return try PaintStrokeSession(StrokeSessionInit(
                layerId: layer.id, surface: layer.pixelSurface, offset: layer.pixelOffset, lockTransparency: false,
                brush: b, color: [0, 0, 0, 255], background: rgbaOf(d.paper.color), grain: nil, paperDepth: 0, seed: 0,
                colorHex: i.color?.lowercased() ?? self.color, affineCopies: [], copies: [IDENTITY_COPY], mixerLoad: EMPTY_MIXER_LOAD, secondary: nil, selection: nil,
                inputFilter: strokeInputFilter(i), paint: nil
            ))
        }
        // A portal (#1011) is the painting's, not the layer's: a locked or hidden layer doesn't stop it.
        if brush.engine == "portal" {
            if (d.portals?.count ?? 0) >= MAX_PORTALS { throw PaintEditorError("The painting already has \(MAX_PORTALS) portals, the most it can; remove one first (remove_portals, or clear_portals).") }
            // The stroke lays nothing: its path becomes the portal when it ends.
            return try PaintStrokeSession(StrokeSessionInit(
                layerId: layer.id, surface: layer.pixelSurface, offset: layer.pixelOffset, lockTransparency: false,
                brush: brush, color: [0, 0, 0, 255], background: rgbaOf(d.paper.color), grain: nil, paperDepth: 0, seed: 0,
                colorHex: "#000000", affineCopies: [], copies: [IDENTITY_COPY], mixerLoad: EMPTY_MIXER_LOAD, secondary: nil, selection: nil,
                inputFilter: strokeInputFilter(i), paint: nil
            ))
        }
        if isLayerLocked(layer.locks, .pixels) { throw PaintEditorError("Layer \"\(layer.name)\" has its pixels locked; unlock it (update_layer locks) to paint on it.") }
        if !layer.visible { throw PaintEditorError("Layer \"\(layer.name)\" is hidden; show it (update_layer visible true) to paint on it.") }
        if brush.engine == "vortex" && wet.wetLayerIds().contains(layer.id) {
            brush.engine = "wet"
            brush.wet.tool = "vortex"
        }
        if let refusal = mutationBrushRefusal(brush) { throw PaintEditorError(refusal) }
        if brush.ghost != nil {
            if brush.light.amount > 0 { throw PaintEditorError("Ghost paint (\(brush.name)) shares the wet light channel and can't emit light; set light.amount to 0 or ghost to null (set_brush).") }
            if (i.paint.map(isPaintEffectPaint) ?? false) || (i.paint == nil && i.color == nil && effectPaint != nil) {
                throw PaintEditorError("Ghost paint (\(brush.name)) needs a single colour to subtract as it fades, so it can't paint with an effect; set a solid colour (set_color) or pass color to paint_stroke.")
            }
            if brush.behavior.multicolor.mode != "off" { throw PaintEditorError("Ghost paint (\(brush.name)) needs a single colour to subtract as it fades, so it can't use multi-colour paint; set behavior.multicolor.mode to \"off\" (set_brush).") }
            let gCol = try i.color.map { try parseColor(.string($0)) } ?? (ownColour(i.brushId) ?? self.color)
            if try strokeGradient(i, brush, gCol) != nil { throw PaintEditorError("Ghost paint (\(brush.name)) needs a single colour to subtract as it fades, so it can't paint a gradient; set a solid colour (set_color) or pass color to paint_stroke.") }
            if d.light?.get(layer.id)?.tiles.isEmpty == false || (wet.world?.hasLane(layer.id) == true && wet.world?.isLit(layer.id) == true) {
                throw PaintEditorError("Layer \"\(layer.name)\" holds light paint, and ghost paint shares the wet light channel; paint on another layer (add_layer) or clear the light first (clear_light).")
            }
        }
        let effect = try strokeEffect(i, brush)
        // A hand-painted path stroke is painted again from its path at the end, and the wet simulation can't be.
        if i.points == nil, i.paint == nil, effect?.source.map?.by == "path", isWetBrush(brush) {
            throw PaintEditorError("The \(brush.name) brush paints wet media, which can't follow a path that isn't known until the stroke ends; paint with a dry brush, set_effect_paint with by: \"stroke\", or give the points to paint_stroke.")
        }
        if brush.light.amount > 0 {
            if brush.engine == "sticker" { throw PaintEditorError("The \(brush.name) brush sprays stickers, which don't take light yet; paint light with a dab or particle light brush (glow-gel, neon-marker; list_brush_presets lists them), or set light.amount to 0 (set_brush).") }
            if (wet.world?.hasLane(layer.id) == true && wet.world?.getGhost(layer.id) != nil) || wet.settings.get(layer.id)?.ghost != nil {
                throw PaintEditorError("Layer \"\(layer.name)\" has ghost paint fading on it, which uses the wet light channel; paint light on another layer (add_layer), or finish the ghost first (dry_paint).")
            }
        }
        if brush.fluorescence.amount > 0 && (brush.engine == "sticker" || brush.engine == "antimatter" || isWetBrush(brush)) {
            throw PaintEditorError("The \(brush.name) brush paints \(brush.engine == "sticker" ? "stickers" : brush.engine == "antimatter" ? "antimatter" : "wet media"), which don't take UV-fluorescent ink; use a dry mark brush (uv-marker; list_brush_presets), or set fluorescence.amount to 0 (set_brush).")
        }
        if brush.thermochromic.hotColor != nil && (brush.engine == "sticker" || brush.engine == "antimatter" || isWetBrush(brush)) {
            throw PaintEditorError("The \(brush.name) brush paints \(brush.engine == "sticker" ? "stickers" : brush.engine == "antimatter" ? "antimatter" : "wet media"), which don't take thermochromic ink; use a dry mark brush (thermo-ink; list_brush_presets), or remove thermochromic (set_brush).")
        }
        if brush.ferro.amount > 0 && (brush.engine == "sticker" || brush.engine == "antimatter") { throw PaintEditorError("The \(brush.name) brush sprays stickers, which don't hold liquid ferrofluid; paint ferrofluid with a dab or impasto brush (ferrofluid, ferro-ink; list_brush_presets lists them), or set ferro.amount to 0 (set_brush).") }
        if brush.ferro.amount > 0 && isWetBrush(brush) { throw PaintEditorError("The \(brush.name) brush paints wet media, while ferrofluid is its own magnetic relief fluid; use a dry or impasto brush with ferro (ferrofluid, ferro-ink), or set ferro.amount to 0 (set_brush).") }
        if d.liveStrokes?.get(layer.id) != nil, let why = liveStrokeRefusal(brush) { throw PaintEditorError("Layer \"\(layer.name)\" is a stroke layer. \(why)") }
        if d.liveStrokes?.get(layer.id) != nil, let e = effect?.source, e.live {
            // Each live source needs a renderer every frame.
            let sources = liveEffects(d).sources
            if !sources.contains(where: { $0.key == e.key }) && sources.count >= MAX_LIVE_EFFECT_SOURCES {
                throw PaintEditorError("The painting already plays \(MAX_LIVE_EFFECT_SOURCES) live effects, the most it can; paint with one of them, or set_effect_paint with live false to bake this one.")
            }
        }
        let stickerLayer = d.stickers?.get(layer.id)?.isEmpty == false
        if brush.engine == "sticker" {
            if !stickerLayer && contentBounds(layer.pixelSurface) != nil { throw PaintEditorError("Layer \"\(layer.name)\" already has paint; spray stickers onto an empty layer (add_layer) so they stay editable.") }
        } else if stickerLayer {
            throw PaintEditorError("Layer \"\(layer.name)\" is a sticker layer (its pixels are drawn from its stickers); paint on another layer (add_layer).")
        }
        var wetInit: (driver: WetStrokeDriver, surface: () -> TiledSurface)? = nil
        var didDry = false
        var scraperDriver: ScraperStrokeDriver? = nil
        if brush.engine == "scraper" {
            scraperDriver = try scraperSessionDriver(d, &i, &layer, brush)
        } else if isWetBrush(brush) {
            wetInit = try wetSessionDriver(d, &i, &layer, brush, effect)
        } else if brush.engine == "ripple" {
            let targetIds = Set(rippleTargets(d, layer.id, i.targets).map(\.id))
            let wetVis = wet.wetLayerIds().filter { targetIds.contains($0) }
            if !wetVis.isEmpty {
                dryLayersFirst(wetVis)
                didDry = true
                if let dried = findLayer(doc.layers, layer.id)?.layer { layer = dried }
            }
        } else if brush.engine == "antimatter" {
            var targetIds = Set(antimatterTargets(d, i.targets).map(\.id))
            targetIds.insert(layer.id)
            let wetVis = wet.wetLayerIds().filter { targetIds.contains($0) }
            if !wetVis.isEmpty {
                dryLayersFirst(wetVis)
                didDry = true
                if let dried = findLayer(doc.layers, layer.id)?.layer { layer = dried }
            }
        } else if wet.wetLayerIds().contains(layer.id) {
            // A dry brush on wet paint: the paint dries first (in the same undo step).
            dryLayersFirst([layer.id])
            if let dried = findLayer(doc.layers, layer.id)?.layer { layer = dried }
        }
        if brush.mutation != nil && !isWetBrush(brush) && !answeringMutation && !previewing {
            let targetLayer = layer
            let existingTempId = mutations.first(where: { $0.state == "settling" && $0.medium == "dry" && $0.layerId == targetLayer.id && $0.tempLayerId != nil && (findLayer(d.layers, $0.tempLayerId!) != nil || findLayer(doc.layers, $0.tempLayerId!) != nil) })?.tempLayerId
                ?? tempLayerTargets.first(where: { tid, lid in lid == targetLayer.id && (findLayer(d.layers, tid) != nil || findLayer(doc.layers, tid) != nil) && !mutations.contains(where: { $0.tempLayerId == tid && $0.state != "settling" }) })?.key
            if let existingTempId, let existingLayer = findLayer(d.layers, existingTempId)?.layer ?? findLayer(doc.layers, existingTempId)?.layer {
                layer = existingLayer
            } else {
                let temp = createPaintLayer("Mutation").copy(clipped: targetLayer.clipped, temporary: .some(true))
                tempLayerTargets[temp.id] = targetLayer.id
                setDocSilently(doc.with { $0.layers = insertAfter(doc.layers, targetLayer.id, temp) })
                layer = temp
            }
        }
        // A brush with its own colour paints it (resolved for the scheme now, and recorded with the stroke).
        var color = try i.color.map { try parseColor(.string($0)) } ?? (ownColour(i.brushId) ?? self.color)
        var traced: String? = nil
        if i.color == nil, let start = i.start, let t = guides.tracing, t.visible, t.sampleColors { traced = try sampleTracingColor(start.x, start.y) }
        if let traced {
            color = traced
        } else if i.color == nil {
            dualColor = dualPaint(i.brushId)
            if let dual = dualColor { color = dual.side(scheme) }
        }
        let perspective = guides.perspective
        let snapper = i.snapToPerspective == true && perspective.enabled && perspective.snap ? PerspectiveSnapper(perspective) : nil
        let useStencils = i.stencils != false
        let stencilSnapper = useStencils && guides.stencils.contains(where: { $0.enabled && $0.mode == "guide" }) ? StencilSnapper(guides.stencils) : nil
        // Stickers are objects drawn whole, so a mask would only clip them until the next edit.
        if brush.engine == "sticker" && i.maskStencils == nil && useStencils && stencilSelection() != nil {
            let masks = guides.stencils.filter { $0.enabled && $0.mode == "mask" }.map(\.id)
            throw PaintEditorError("Stickers can't be clipped by mask stencils (\(masks.joined(separator: ", "))): they are objects drawn whole. Hide them (update_stencil enabled false) to spray stickers, or erase stickers you don't want (remove_stickers).")
        }
        let selection = brush.engine == "sticker" ? nil : i.maskStencils.map { stencilSelection($0) } ?? (useStencils ? stencilSelection() : nil)
        var inputFilter: ((PenPoint) -> PenPoint)? = nil
        if snapper != nil || stencilSnapper != nil {
            inputFilter = { p in
                let q = snapper?.snap(p) ?? p
                return stencilSnapper?.snap(q) ?? q
            }
        }
        // The surface's warp bends live and tool strokes; replays (stencils: false) paint the points it already bent.
        if useStencils, let warp = surfaceWarpFilter() {
            let snap = inputFilter
            inputFilter = { p in warp(snap?(p) ?? p) }
        }
        let rgba = rgbaOf(color)
        let seed: Int
        if let s = i.seed { seed = s } else {
            seed = Int(PixerateRandom.mix32(UInt32(truncatingIfNeeded: seedCounter &* 0x9E37_79B1)) & 0x7FFF_FFFF)
            seedCounter += 1
        }
        let copySet = strokeCopySet(d, i, brush)
        let copies = copySet.affine
        let gradient = effect != nil ? nil : try strokeGradient(i, brush, color)
        // Only a stroke that paints its one colour keeps the pair (gradient and effect paint have their own colours).
        let keptDual: PaintDualColor? = dualColor.flatMap { dual in gradient == nil && effect == nil && dual.side(scheme) == color ? dual : nil }
        let initValues = StrokeSessionInit(
            layerId: layer.id, surface: layer.pixelSurface, offset: layer.pixelOffset, lockTransparency: isLayerLocked(layer.locks, .transparency),
            brush: brush, color: rgba, background: rgbaOf(d.paper.color), grain: paperGrain(d.paper), paperDepth: d.paper.depth, seed: seed,
            colorHex: color, dualColor: keptDual, affineCopies: copies, copies: copySet.engine,
            mixerLoad: i.load ?? brushLoadForStroke(brush, mixerLoad, [Double(rgba[0]) / 255, Double(rgba[1]) / 255, Double(rgba[2]) / 255]),
            secondary: rgbaOf(secondaryColor), selection: selection, inputFilter: inputFilter, paint: gradient
        )
        var withLight = initValues
        withLight.portals = copySet.watch
        withLight.portalExits = copySet.exits
        withLight.effect = effect
        withLight.wet = wetInit
        withLight.scraper = scraperDriver
        if brush.engine == "impasto" {
            withLight.thick = d.thick?.get(layer.id) ?? emptyThickChannels()
        } else if brush.engine == "vortex" {
            withLight.relief = d.thick?.get(layer.id)
        } else if wetInit == nil && scraperDriver == nil && brush.engine != "sticker" && brush.engine != "antimatter" && brush.engine != "ripple" {
            addFilmInputs(&withLight, d.thick?.get(layer.id), brush)
        }
        if brush.engine == "sticker" {
            withLight.stickerNextId = nextStickerNumber(d)
            withLight.stickerArt = stickerArt.get
            withLight.stickerVariant = { [weak self] ref in
                guard let self else { return "light" }
                return self.stickerArt.variantFor(ref, dark: self.colorScheme == "dark")
            }
        }
        if brush.engine == "antimatter" {
            let sourceDoc = didDry ? doc : d
            withLight.antimatter = antimatterTargets(sourceDoc, i.targets)
        }
        if brush.engine == "ripple" {
            let sourceDoc = didDry ? doc : d
            withLight.ripple = rippleTargets(sourceDoc, layer.id, i.targets)
        }
        withLight.stampArt = stampArt
        let noTwins = wetInit == nil && scraperDriver == nil && brush.engine != "sticker" && brush.engine != "antimatter" && brush.engine != "ripple"
        if noTwins && (brush.light.amount > 0 || d.light?.get(layer.id) != nil) { withLight.light = d.light?.get(layer.id) ?? emptyLight() }
        if noTwins && (brush.ferro.amount > 0 || d.ferro?.get(layer.id) != nil) { withLight.ferro = d.ferro?.get(layer.id) ?? emptyFerro() }
        if noTwins && (brush.fluorescence.amount > 0 || d.fluor?.get(layer.id) != nil) { withLight.fluor = d.fluor?.get(layer.id) ?? emptyFluor() }
        if noTwins && (brush.thermochromic.hotColor != nil || d.thermo?.get(layer.id) != nil) { withLight.thermo = d.thermo?.get(layer.id) ?? emptyThermo() }
        if noTwins && (brushChroma(brush) != nil || d.chroma?.get(layer.id) != nil) { withLight.chroma = d.chroma?.get(layer.id) ?? emptyChroma() }
        if noTwins && (brush.phosphor != nil || d.phosphor?.get(layer.id) != nil) { withLight.phosphor = d.phosphor?.get(layer.id) ?? emptyPhosphor() }
        let session = try PaintStrokeSession(withLight)
        session.maskStencils = i.maskStencils
        // A stroke layer redraws from its strokes, so the ground's deposit rule is for hand-painted layers.
        let deposit: SurfaceDeposit? = i.deposit ?? (useStencils ? surfaceDeposit() : nil)
        session.deposit = deposit != nil && d.liveStrokes?.get(session.layerId) == nil && depositTakes(brush.engine) ? deposit : nil
        if let w = wetInit { wet.driver = w.driver }
        return session
    }

    /// The fuel layers of an antimatter stroke: every visible, non-temporary pixel layer (group
    /// opacity multiplied in), or on a replay exactly the recorded `targetIds` whatever their
    /// visibility now. The editable ones (not locked, stroke, sticker or effect layers) change.
    /// A port of the TS core's `antimatterTargetsOf`.
    func antimatterTargets(_ d: PaintDocumentState, _ targetIds: [String]?) -> [AntimatterTarget] {
        let targetSet: Set<String>? = targetIds.flatMap { $0.isEmpty ? nil : Set($0) }
        var out: [AntimatterTarget] = []
        func hasForcedDescendant(_ list: [PaintLayer]) -> Bool {
            guard let targetSet else { return false }
            return list.contains { l in l.type == "group" ? hasForcedDescendant(l.children ?? []) : targetSet.contains(l.id) }
        }
        func walk(_ list: [PaintLayer], _ groupOpacity: Double, _ groupVisible: Bool) {
            for l in list {
                if l.type == "group" {
                    let vis = groupVisible && l.visible
                    let children = l.children ?? []
                    if vis || hasForcedDescendant(children) {
                        walk(children, groupOpacity * (l.visible ? l.opacity : 1), vis)
                    }
                    continue
                }
                if !l.isPixel || l.temporary == true { continue }
                let vis = groupVisible && l.visible
                if let targetSet { if !targetSet.contains(l.id) { continue } } else if !vis { continue }
                let canEdit = !isLayerLocked(l.locks, .pixels)
                    && d.liveStrokes?.get(l.id) == nil
                    && d.stickers?.get(l.id)?.isEmpty != false
                    && d.effectLayers?.get(l.id) == nil
                let base = wet.isWet(l.id) ? ((try? wet.world?.displayGpu(l.id).surface) ?? l.pixelSurface) : l.pixelSurface
                out.append(AntimatterTarget(
                    id: l.id,
                    editable: canEdit,
                    lockTransparency: isLayerLocked(l.locks, .transparency),
                    opacity: groupOpacity * (l.visible ? l.opacity : (l.opacity != 0 ? l.opacity : 1)),
                    offset: l.pixelOffset,
                    base: base,
                    baseLight: d.light?.get(l.id),
                    baseThick: d.thick?.get(l.id),
                    baseInks: LayerInks(d, l.id)
                ))
            }
        }
        walk(d.layers, 1, true)
        return out
    }

    /// Visible, non-temporary pixel layers at and below `activeLayerId` that a ripple stroke
    /// distorts (or on replay, the recorded `targetIds`). Layers above `activeLayerId` stay untouched.
    func rippleTargets(_ d: PaintDocumentState, _ activeLayerId: String, _ targetIds: [String]?) -> [RippleTarget] {
        let targetSet: Set<String>? = targetIds.flatMap { $0.isEmpty ? nil : Set($0) }
        var out: [RippleTarget] = []
        var reachedActive = false
        func hasForcedDescendant(_ list: [PaintLayer]) -> Bool {
            guard let targetSet else { return false }
            return list.contains { l in l.type == "group" ? hasForcedDescendant(l.children ?? []) : targetSet.contains(l.id) }
        }
        func walk(_ list: [PaintLayer], _ groupVisible: Bool) -> Bool {
            for l in list {
                if l.type == "group" {
                    let vis = groupVisible && l.visible
                    let children = l.children ?? []
                    if vis || hasForcedDescendant(children) {
                        if walk(children, vis) { return true }
                    }
                    continue
                }
                if !l.isPixel || l.temporary == true { continue }
                let vis = groupVisible && l.visible
                if let targetSet {
                    if !targetSet.contains(l.id) { continue }
                } else if !vis {
                    if l.id == activeLayerId {
                        reachedActive = true
                        return true
                    }
                    continue
                }
                let canEdit = !isLayerLocked(l.locks, .pixels)
                    && d.liveStrokes?.get(l.id) == nil
                    && d.stickers?.get(l.id)?.isEmpty != false
                    && d.effectLayers?.get(l.id) == nil
                let base = wet.isWet(l.id) ? ((try? wet.world?.displayGpu(l.id).surface) ?? l.pixelSurface) : l.pixelSurface
                out.append(RippleTarget(
                    id: l.id,
                    editable: canEdit,
                    lockTransparency: isLayerLocked(l.locks, .transparency),
                    offset: l.pixelOffset,
                    base: base,
                    baseLight: d.light?.get(l.id),
                    baseThick: d.thick?.get(l.id),
                    baseInks: LayerInks(d, l.id)
                ))
                if targetSet == nil && l.id == activeLayerId {
                    reachedActive = true
                    return true
                }
            }
            return reachedActive
        }
        _ = walk(d.layers, true)
        return out
    }

    /**
     * A stroke's copies (#1011): its extra copies as affine maps (recorded with it), and every copy
     * as the engine paints it. A stroke whose brush goes through portals also gets its portal exits:
     * the recorded ones for a replay (`portalExits`), or, for a live or tool stroke on a painting with
     * two or more portals, one closed copy per ordered pair and a watch that opens them.
     */
    /// Perspective and stencil snapping, then the surface's warp (live and tool strokes only), for a stroke's raw samples.
    func strokeInputFilter(_ i: PaintStrokeInit) -> ((PenPoint) -> PenPoint)? {
        let perspective = guides.perspective
        let snapper = i.snapToPerspective == true && perspective.enabled && perspective.snap ? PerspectiveSnapper(perspective) : nil
        let useStencils = i.stencils != false
        let stencilSnapper = useStencils && guides.stencils.contains(where: { $0.enabled && $0.mode == "guide" }) ? StencilSnapper(guides.stencils) : nil
        var inputFilter: ((PenPoint) -> PenPoint)? = nil
        if snapper != nil || stencilSnapper != nil {
            inputFilter = { p in
                let q = snapper?.snap(p) ?? p
                return stencilSnapper?.snap(q) ?? q
            }
        }
        if useStencils, let warp = surfaceWarpFilter() {
            let snap = inputFilter
            inputFilter = { p in warp(snap?(p) ?? p) }
        }
        return inputFilter
    }

    func strokeCopySet(_ d: PaintDocumentState, _ i: PaintStrokeInit, _ brush: PaintBrush) -> (affine: [Affine], engine: [StrokeCopy], watch: PortalWatch?, exits: [PortalExit]?) {
        let affine = (i.copies ?? strokeCopies()).filter { m in m.enumerated().contains { $0.element != IDENTITY_AFFINE[$0.offset] } }
        let plain = ([IDENTITY_AFFINE] + affine).map(affineCopy)
        if !portalTakes(brush) { return (affine, plain, nil, nil) }
        if let given = i.portalExits {
            let exits = given.filter { $0.slot > affine.count }
            return exits.isEmpty ? (affine, plain, nil, nil) : (affine, strokeEngineCopies(affine, exits), nil, exits)
        }
        let portals = d.portals ?? []
        if i.stencils == false || portals.count < 2 { return (affine, plain, nil, nil) }
        let watch = PortalWatch(portals, 1 + affine.count)
        let closed = watch.maps().map { m -> StrokeCopy in
            var c = affineCopy(m)
            c.from = .infinity
            return c
        }
        return (affine, plain + closed, watch, nil)
    }

    /// The portal a portal brush stroke makes (#1011), or nil when it has no points.
    func portalOf(_ session: PaintStrokeSession, _ d: PaintDocumentState) throws -> PaintPortal? {
        if session.points.isEmpty { return nil }
        var n = 1
        for p in d.portals ?? [] where p.id.hasPrefix("p") {
            if let k = Int(p.id.dropFirst()), String(k) == String(p.id.dropFirst()) { n = Swift.max(n, k + 1) }
        }
        return try makePortal("p\(n)", session.points.map { PortalPoint(x: $0.x, y: $0.y) }, Swift.max(1, session.initValues.brush.tip.size))
    }

    /// Where each exit a live or tool stroke opened (#1011) put its paint: the mapped path from the exit on, padded by the tip.
    func portalExitResults(_ session: PaintStrokeSession) -> [PortalExitResult] {
        guard let watch = session.initValues.portals else { return [] }
        let maps = watch.maps()
        let pad = session.initValues.brush.tip.size / 2 + 1
        let pts = session.points
        return watch.opened.map { o in
            let m = maps[o.copy - watch.firstCopy]
            var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
            for k in o.from..<pts.count {
                let q = applyAffine(m, pts[k].x, pts[k].y)
                x0 = Swift.min(x0, q.x)
                y0 = Swift.min(y0, q.y)
                x1 = Swift.max(x1, q.x)
                y1 = Swift.max(y1, q.y)
            }
            let x = Int((x0 - pad).rounded(.down))
            let y = Int((y0 - pad).rounded(.down))
            return PortalExitResult(enteredPortalId: watch.portals[o.entered].id, exitPortalId: watch.portals[o.exit].id, from: o.from,
                                    bounds: RasterRect(x: x, y: y, width: Int((x1 + pad).rounded(.up)) - x, height: Int((y1 + pad).rounded(.up)) - y))
        }
    }

    func record(_ s: PaintStrokeSession) -> RecordedStroke {
        let id = "s\(strokeCounter)"
        strokeCounter += 1
        return recordOf(s, id)
    }

    /// A stroke as `record` records it, under `id` (a live stroke: as far as it has got).
    func recordOf(_ s: PaintStrokeSession, _ id: String) -> RecordedStroke {
        let i = s.initValues
        var stroke = RecordedStroke(id: id, layerId: s.layerId, brush: i.brush, color: i.colorHex, points: s.points, seed: i.seed)
        if let dual = i.dualColor {
            stroke.dualColor = dual
            // On a stroke layer the document draws a dual-colour stroke in its light side, whoever painted it (the view shows the scheme's).
            if doc.liveStrokes?.get(s.layerId) != nil { stroke.color = dual.light }
        }
        if !i.affineCopies.isEmpty { stroke.copies = i.affineCopies }
        if let e = i.effect { stroke.effect = e.source } else if let p = i.paint { stroke.paint = p }
        if i.mixerLoad.reservoir != nil || i.mixerLoad.pickup != nil { stroke.load = i.mixerLoad }
        if let w = i.wet {
            stroke.steps = w.driver.steps
            // Pen-up applied at a later clock than the last point (the simulation ran in between): a replay ends it there too.
            if let end = w.driver.endStep, let last = w.driver.steps.last, end > last { stroke.endStep = end }
        }
        // The fuel layers the stroke read (visible pixel layers at the time, or the replayed ones): a replay reads fuel from exactly these.
        if s.antimatterDriver != nil, let fuel = i.antimatter, !fuel.isEmpty { stroke.targets = fuel.map(\.id) }
        if s.rippleDriverInstance != nil, let rpTargets = i.ripple, !rpTargets.isEmpty { stroke.targets = rpTargets.map(\.id) }
        if let sc = i.scraper { stroke.scrapeLayerIds = sc.layerIds }
        if let dep = s.deposit { stroke.deposit = dep }
        let exits = s.portalExits()
        if !exits.isEmpty { stroke.portalExits = exits }
        if i.selection != nil {
            let masks = (s.maskStencils ?? guides.stencils).filter { $0.enabled && $0.mode == "mask" }
            if !masks.isEmpty { stroke.stencils = masks }
        }
        return stroke
    }

    /// Runs a whole stroke against `d` without touching the editor; returns the new document.
    func runStroke(_ d: PaintDocumentState, _ i: PaintStrokeInit, _ points: [PenPoint]) throws -> (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush) {
        var i = i
        if i.points == nil { i.points = points }
        // A stroke layer's document pixels are drawn in the light side of dual colours (the view shows the scheme's).
        let target = i.layerId ?? d.activeLayerId
        paintScheme = target.flatMap { d.liveStrokes?.get($0) } != nil ? "light" : nil
        let session: PaintStrokeSession
        do {
            defer { paintScheme = nil }
            try requireElasticLayer(d, i)
            try requireMarblingLayer(d, i)
            session = try sessionFor(d, i)
        }
        try session.push(points)
        return try endStroke(d, session)
    }

    /// After a wet stroke ends: no live driver; with instant dry the layer dries at once. Returns `out` with the dried pixels.
    func finishWetStroke(_ out: PaintDocumentState, _ session: PaintStrokeSession, _ result: inout PaintStrokeResult, at: Int) -> PaintDocumentState {
        wet.driver = nil
        var out = out
        if wet.instantDry && result.strokeId != nil {
            _ = try? wet.dry(session.layerId)
            logWet("dry", layerId: session.layerId, at: at)
            if let dried = findLayer(doc.layers, session.layerId)?.layer {
                out = out.with { $0.layers = mapLayer(out.layers, session.layerId) { $0.withSurface(dried.pixelSurface) } }
            }
        }
        result.wet = wet.isWet(session.layerId)
        return out
    }

    /// Ends a stroke session and returns `d` with its pixels and its recorded stroke.
    func endStroke(_ d: PaintDocumentState, _ session: PaintStrokeSession) throws -> (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush) {
        var result = try session.end()
        if session.initValues.brush.marbling != nil {
            // A marbling stroke lays nothing: its caller turns the path into drops or drags.
            endedMarblingStroke = (session.layerId, session.initValues.colorHex, session.points)
            return (d, result, session.initValues.brush)
        }
        if session.initValues.brush.engine == "portal" {
            // The stroke's path becomes a portal (#1011); no pixels change.
            guard let portal = try portalOf(session, d) else { return (d, result, session.initValues.brush) }
            result.portal = portalSummaryJSON(portal)
            return (d.with { $0.portals = (d.portals ?? []) + [portal] }, result, session.initValues.brush)
        }
        if portalTakes(session.initValues.brush) { result.portalExits = portalExitResults(session) }
        noteAntimatterDriver(session.antimatterDriver)
        var out = d
        if var surface = session.surfaceAfter {
            let stroke = record(session)
            result.strokeId = stroke.id
            paintedBounds[stroke.key] = .some(redrawArea(session))
            noteVortexAnimation(session, strokeId: stroke.id)
            noteRippleDriver(session, strokeId: stroke.id)
            noteGradientCycleAnimation(session, strokeId: stroke.id)
            noteFilmSettleAnimation(session, strokeId: stroke.id)
            if let scraper = session.initValues.scraper {
                let scraped = scraper.commitToDocument(d)
                out = scraped.doc.with { $0.strokes = d.strokes + [stroke] }
                return (out, result, session.initValues.brush)
            }
            let wetStroke = session.initValues.wet != nil
            var thick = session.thickChannels()
            let nextFilm = session.filmChannel() ?? session.initValues.wet?.driver.initValues.film?.surface()
            let nextPuff = session.puffChannel()
            let nextWax = session.waxChannel()
            let nextFlock = session.flockChannel() ?? session.initValues.wet?.driver.initValues.film?.flockSurface()
            if thick == nil, nextFilm != nil || nextPuff != nil || nextWax != nil {
                var ch = d.thick?.get(session.layerId) ?? emptyThickChannels()
                if let nextFilm { ch.film = nextFilm }
                if let nextFlock { ch.flock = nextFlock }
                if let nextPuff {
                    ch.puff = nextPuff
                    ch.puffStyle = prunePuffStyle(ch.puffStyle, nextPuff)
                }
                if let nextWax { ch.wax = nextWax }
                thick = ch
            }
            if let instantPuff = session.instantPuffChannel(), let ch = thick, let baked = bakeInstantPuff(surface, ch, instantPuff) {
                surface = baked.color
                thick = baked.thick
            }
            if wetStroke, let f = wet.patterns.get(session.layerId), f.enabled {
                var s = wet.settingsOf(session.layerId)
                s.livePatterns = f.settings
                wet.settings.set(session.layerId, s)
                if f.settings.relief > 0 && !f.tiles.isEmpty {
                    let base = thick ?? d.thick?.get(session.layerId) ?? emptyThickChannels()
                    var ch = base
                    ch.height = f.applyReliefHeight(base.height)
                    thick = ch
                }
            }
            // Wet light is shaded from the simulation (it keeps flowing after the stroke, as the paint does).
            let wetLight = wetStroke && wet.world?.hasLane(session.layerId) == true ? try? wet.world!.lightDisplay(session.layerId) : nil
            var baseLayers = d.layers
            if let targetId = tempLayerTargets[session.layerId], findLayer(baseLayers, session.layerId) == nil, let temp = findLayer(doc.layers, session.layerId)?.layer {
                baseLayers = insertAfter(baseLayers, targetId, temp)
            }
            let layerBefore = findLayer(baseLayers, session.layerId)?.layer
            if session.initValues.brush.time != nil, let lb = layerBefore, lb.isPixel {
                let t = try timeSurface(d, lb, stroke)
                surface = t.surface
                result.time = t.reach
            }
            // The ground takes the paint as its deposit rule says (#964).
            if let dep = session.deposit, !wetStroke, session.antimatterOutputs == nil, session.thickChannels() == nil, let lb = layerBefore, lb.isPixel {
                surface = applySurfaceDeposit(dep, lb.pixelSurface, surface, offset: lb.pixelOffset, d.canvas.width, d.canvas.height)
            }
            // Weathering paint goes where the surface under it lets it (#861).
            if let weathering = session.initValues.brush.weathering, !wetStroke, session.antimatterOutputs == nil, session.rippleOutputs == nil, let lb = layerBefore, lb.isPixel {
                let w = applyWeathering(weathering, lb.pixelSurface, surface, d.thick?.get(session.layerId))
                surface = w.surface
                result.weathering = w.report
            }
            var nextCultures: OrderedMap<String, LayerCultureState>?
            if let rpOutputs = session.rippleOutputs, let rpDriver = session.rippleDriverInstance {
                nextCultures = d.cultures
                for ro in rpOutputs where ro.changed {
                    guard var culture = nextCultures?.get(ro.id), let l = findLayer(baseLayers, ro.id)?.layer, l.isPixel else { continue }
                    culture.occupancy = rpDriver.warpMask(culture.occupancy, offset: l.pixelOffset)
                    nextCultures!.set(ro.id, culture)
                }
            } else if let amOutputs = session.antimatterOutputs {
                // Biopaint threads a blast changed are no longer the culture's own, on every layer it changed.
                nextCultures = d.cultures
                for ao in amOutputs where ao.changed {
                    guard let culture = nextCultures?.get(ao.id), let l = findLayer(baseLayers, ao.id)?.layer, l.isPixel else { continue }
                    nextCultures!.set(ao.id, clearOccupancyUnderStroke(culture, l.pixelSurface, ao.surface))
                }
            } else {
                nextCultures = layerBefore.flatMap { applyStrokeCulture(d, session, $0, surface, &result) } ?? d.cultures
            }
            out = d.with { o in
                if let rpOutputs = session.rippleOutputs {
                    var nextLayers = baseLayers
                    for ro in rpOutputs where ro.changed {
                        nextLayers = mapLayer(nextLayers, ro.id) { $0.withSurface(ro.surface) }
                    }
                    o.layers = nextLayers
                    for ro in rpOutputs {
                        if let l = ro.light { o.settingLight(ro.id, l) }
                        o.settingInks(ro.id, ro.inks)
                        if let th = ro.thick {
                            var t = o.thick ?? OrderedMap()
                            if hasThickChannels(th) { t.set(ro.id, th) } else { _ = t.delete(ro.id) }
                            o.thick = t.isEmpty ? nil : t
                        }
                    }
                } else if let amOutputs = session.antimatterOutputs {
                    var nextLayers = baseLayers
                    for ao in amOutputs where ao.changed {
                        nextLayers = mapLayer(nextLayers, ao.id) { $0.withSurface(ao.surface) }
                    }
                    o.layers = nextLayers
                    for ao in amOutputs {
                        if let l = ao.light { o.settingLight(ao.id, l) }
                        o.settingInks(ao.id, ao.inks)
                        if let th = ao.thick {
                            var t = o.thick ?? OrderedMap()
                            if hasThickChannels(th) { t.set(ao.id, th) } else { _ = t.delete(ao.id) }
                            o.thick = t.isEmpty ? nil : t
                        }
                    }
                } else {
                    o.layers = mapLayer(baseLayers, session.layerId) { $0.withSurface(surface, offset: wetStroke ? LayerOffset(x: 0, y: 0) : nil) }
                    o.settingLight(session.layerId, session.lightChannel ?? wetLight)
                    if let thick {
                        var t = o.thick ?? OrderedMap()
                        if hasThickChannels(thick) { t.set(session.layerId, thick) } else { _ = t.delete(session.layerId) }
                        o.thick = t.isEmpty ? nil : t
                    }
                }
                o.strokes = d.strokes + [stroke]
                o.cultures = nextCultures
                if let fc = session.ferroChannel {
                    let b = session.initValues.brush
                    o.settingFerro(session.layerId, fc, settings: b.ferro.amount > 0 ? b.ferro : (d.ferroSettings?.get(session.layerId) ?? DEFAULT_FERRO))
                }
                o.settingFluor(session.layerId, session.fluorChannel)
                o.settingThermo(session.layerId, session.thermoChannel)
                o.settingChroma(session.layerId, session.chromaChannel)
                o.settingPhosphor(session.layerId, session.phosphorChannel)
                if let sprayed = session.sprayedStickers {
                    var t = o.stickers ?? OrderedMap()
                    t.set(session.layerId, (t.get(session.layerId) ?? []) + sprayed)
                    o.stickers = t
                }
                if var live = o.liveStrokes, let list = live.get(stroke.layerId) {
                    live.set(stroke.layerId, list + [stroke])
                    o.liveStrokes = live
                }
            }
            // A pixel layer keeps the strokes it can redraw editable (#902); a blast or ripple keeps none.
            if session.antimatterOutputs == nil && session.rippleOutputs == nil { out = withTailStroke(d.with { $0.layers = baseLayers }, out, session, stroke) }
        }
        if let well = wellOf(session, out) {
            out = out.with { $0.gravityWells = (out.gravityWells ?? []) + [well] }
            result.gravityWell = well
        }
        if session.initValues.wet != nil { out = finishWetStroke(out, session, &result, at: out.strokes.count) }
        return (out, result, session.initValues.brush)
    }

    /// Paints one stroke from data (one undo step).
    public func paintStroke(_ i: PaintStrokeInit, points rawPoints: [PenPoint]) throws -> PaintStrokeResult {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before painting another.") }
        try requireNoLiveGroup("painting")
        flushCulturePreview()
        let points = try checkPoints(rawPoints)
        clearBlastAnimation()
        clearRippleAnimation()
        let before = doc
        var i = i
        if i.start == nil { i.start = Point2(x: points[0].x, y: points[0].y) }
        let run: (doc: PaintDocumentState, result: PaintStrokeResult, brush: PaintBrush)
        do { run = try runStroke(doc, i, points) } catch {
            wetOp = nil
            wet.driver = nil
            throw error
        }
        if let load = run.result.mixerLoad { keepLoad(run.brush, load) }
        var result = run.result
        if run.brush.marbling != nil, let ended = endedMarblingStroke {
            endedMarblingStroke = nil
            wetOp = nil
            result.marbling = try finishMarblingStroke(run.brush, ended.layerId, ended.color, ended.points)
            return result
        }
        if run.doc !== before || wetOp != nil {
            let echoed = withEchoSchedule(withWetEvents(run.doc), run.result.strokeId.map { [$0] } ?? [])
            if !echoed.scheduled.isEmpty { result.echoes = echoed.scheduled }
            commit("\(run.brush.name) stroke", echoed.doc, before: before)
            if !lastShyMoves.isEmpty { result.shyMoves = lastShyMoves }
            queueVortexAnimation(after: run.result)
            startPendingRippleAnimation(after: run.result)
            queueGradientCycleAnimation(after: run.result)
            queueFilmSettleAnimation(after: run.result)
            startPendingBlastAnimation(run.result.bounds)
            if let sid = run.result.strokeId, let stroke = doc.strokes.last(where: { $0.id == sid }) {
                recordMutationStroke(stroke, run.result.bounds)
            }
        } else {
            emit()
        }
        return result
    }

    /// Checks stroke samples (finite x and y, pressure 0..1).
    public func checkPoints(_ points: [PenPoint]) throws -> [PenPoint] {
        if points.isEmpty { throw PaintEditorError("points is empty; give at least one {x, y} in document pixels.") }
        for (i, p) in points.enumerated() {
            if !p.x.isFinite || !p.y.isFinite { throw PaintEditorError("points[\(i)] needs finite x and y in document pixels.") }
            if let pr = p.pressure, !(pr >= 0 && pr <= 1) { throw PaintEditorError("points[\(i)].pressure \(jsText(pr)) is out of range; use 0..1.") }
        }
        return points
    }

    public var strokes: [RecordedStroke] { doc.strokes }

    /// The mask stencils' coverage over the canvas (cached per stencil list and canvas size), or nil.
    func stencilSelection(_ stencils: [Stencil]? = nil) -> PaintSelection? {
        let list = stencils ?? guides.stencils
        let size = "\(doc.canvas.width)x\(doc.canvas.height)"
        if let c = stencilCache, c.key == list, c.size == size { return c.mask }
        let mask = stencilMask(list, doc.canvas.width, doc.canvas.height)
        stencilCache = (list, size, mask)
        return mask
    }

    // MARK: - Rendering

    func sources() -> BasicRasterSources { BasicRasterSources(width: doc.canvas.width, height: doc.canvas.height) }

    /// The layers with the live stroke's surface in place (a wet stroke's layer already shows the simulation).
    func currentLayers() -> [PaintLayer] {
        if let override = frameOverride {
            return override.keys.sorted().reduce(doc.layers) { ls, id in mapLayer(ls, id) { $0.withSurface(override[id]!) } }
        }
        guard let live = liveStroke, live.open, !live.isWet else { return schemeLayers(blastFrameLayers(effectFrameLayers(doc.layers))) }
        if let scraper = live.shown.initValues.scraper {
            var layers = doc.layers
            for (id, surface) in scraper.liveSurfaces() {
                layers = mapLayer(layers, id) { $0.withSurface(surface) }
            }
            return layers
        }
        if let amOutputs = live.shown.antimatterOutputs {
            var next = doc.layers
            for ao in amOutputs where ao.changed || ao.id == live.layerId {
                next = mapLayer(next, ao.id) { $0.withSurface(ao.surface) }
            }
            return next
        }
        // The scheme's replay follows the stroke on a layer it shows.
        if shownSchemeReplay() != nil && schemeNeeds().replay.contains(live.layerId) { return schemeLayers(doc.layers) }
        return mapLayer(schemeLayers(doc.layers), live.layerId) { $0.withSurface(live.shownSurface(doc)) }
    }

    /// `wet`: "display" shows wet paint as it is now; "dried" dries it where it is (saving and export).
    func renderLayers(paper: Bool? = nil, layerIds: [String]? = nil, wet wetMode: String = "display", view: Bool = false, age ageOpt: Bool? = nil, backlight withBacklight: Bool = true) -> [ViewLayer] {
        let (vortexShown, winding) = view ? vortexViewLayers(currentLayers()) : (currentLayers(), false)
        let (rippleShown, rippling) = view ? rippleViewLayers(vortexShown) : (vortexShown, false)
        let (shown, cycling) = view ? gradientCycleViewLayers(rippleShown) : (rippleShown, false)
        let base = wetMode == "dried" ? driedLayers(shown, scheme: true) : shown
        let live = liveStroke.flatMap { l -> (layerId: String, channels: ThickChannels)? in
            guard l.open else { return nil }
            if let ch = l.shown.thickChannels() { return (l.layerId, ch) }
            let f = l.shown.filmChannel() ?? l.shown.initValues.wet?.driver.initValues.film?.surface()
            let p = l.shown.puffChannel()
            let w = l.shown.waxChannel()
            if f != nil || p != nil || w != nil {
                var ch = doc.thick?.get(l.layerId) ?? emptyThickChannels()
                if let f { ch.film = f }
                if let fl = l.shown.flockChannel() ?? l.shown.initValues.wet?.driver.initValues.film?.flockSurface() { ch.flock = fl }
                if let p {
                    ch.puff = p
                    ch.puffStyle = prunePuffStyle(ch.puffStyle, p)
                }
                if let w { ch.wax = w }
                return (l.layerId, ch)
            }
            return nil
        }
        let liveFerro = liveStroke.flatMap { l -> (layerId: String, surface: TiledSurface, settings: FerroSettings)? in
            guard l.open, let f = l.shown.currentFerro() else { return nil }
            let b = l.shown.initValues.brush
            return (l.layerId, f, b.ferro.amount > 0 ? b.ferro : (doc.ferroSettings?.get(l.layerId) ?? DEFAULT_FERRO))
        }
        let useAge = (ageOpt ?? view) && isAgeActive(age)
        let paintedCount = useAge ? Swift.max(1, paintedPixelLayers(base).count) : 1
        var layers = lightLayers(uvLayers(litLayers(chromaLayers(thermoLayers(base)), liveThick: live, liveFerro: liveFerro, useAge: useAge, paintedLayerCount: paintedCount, view: view)), liveThick: live)
        if let layerIds {
            layers = layerIds.compactMap { id in findLayer(layers, id)?.layer ?? getLayer(id) }.map { $0.copy(visible: true) }
        }
        // Ageing is one pass over the composite (paper and paint), not inside each layer: a Multiply
        // layer is not yellowed twice and an Add (light spill) layer does not take the dust and bleach.
        var top = layers.map(ViewLayer.init)
        // Only the layers drawn mark the paint (`layerIds` picks some, shown whatever their visibility).
        let fieldBase = layerIds.map { ids in ids.compactMap { id in (findLayer(base, id)?.layer ?? getLayer(id))?.copy(visible: true) } } ?? base
        if useAge { top.append(ageNode(fieldBase, paintedLayerCount: paintedCount, liveThick: live)) }
        // Backlit paper shines through everything, the aged painting included: its light goes on top.
        let baseIsCommitted = !winding && !cycling && !rippling && (liveStroke?.open != true || liveStroke!.isWet) && !hasActiveBlastAnimation && (wetMode != "dried" || wet.wetLayerIds().isEmpty)
        if withBacklight && paper != false && layerIds == nil, let backlight = backlightLayer(base, baseIsCommitted: baseIsCommitted, liveThick: live) { top.append(ViewLayer(backlight)) }
        let scene = sceneUv(roomLight, uvLight)
        let effectivePaper = scene.on ? uvPaper(doc.paper, scene) : doc.paper
        let paperEmitters = (lighting.emissiveCast ?? 0) > 0 ? extractSceneLightEmitters(base, view: view) : nil
        let paperLocalLights: (light: PaintLighting, emitters: [LightEmitter]?)? =
            ((lighting.point != nil && (lighting.point?.intensity ?? 0) > 0) || !(paperEmitters?.isEmpty ?? true))
            ? (lighting, paperEmitters)
            : nil
        var under: [ViewLayer] = paper == false ? [] : [ViewLayer.paper(effectivePaper, light: lighting, localLights: paperLocalLights)]
        if paper != false, let p = doc.paperEffect { under.append(paperEffectNode(p)) }
        var out = under + top
        if view && xrayView { out.append(xrayNode(base)) }
        return out
    }

    /// The pixel layers that are drawn and hold paint, bottom first: visible, non-empty, not inside a hidden group.
    func paintedPixelLayers(_ layers: [PaintLayer]) -> [PaintLayer] {
        var out: [PaintLayer] = []
        func walk(_ list: [PaintLayer]) {
            for l in list where l.visible {
                if let c = l.children { walk(c) } else if l.isPixel && !l.pixelSurface.tiles.isEmpty { out.append(l) }
            }
        }
        walk(layers)
        return out
    }

    /// Time-machine ageing as one pass over the composite (above the painted layers, below the backlight); `base` gives where the paint is.
    func ageNode(_ base: [PaintLayer], paintedLayerCount: Int, liveThick: (layerId: String, channels: ThickChannels)? = nil) -> ViewLayer {
        var field: [AgeFieldLayer] = []
        for l in paintedPixelLayers(base) {
            let ch = liveThick?.layerId == l.id ? liveThick!.channels : doc.thick?.get(l.id)
            field.append(AgeFieldLayer(surface: l.pixelSurface, height: ch?.height, offset: l.pixelOffset))
        }
        return ViewLayer.age(age, field: field, layerCount: paintedLayerCount)
    }

    /// Light paint over the layers: glow in each layer's pixels, and its spill as a Linear Dodge (Add) layer directly above it.
    func lightLayers(_ layers: [PaintLayer], liveThick: (layerId: String, channels: ThickChannels)? = nil) -> [PaintLayer] {
        let light = doc.light ?? OrderedMap()
        var ids = light.keys
        for id in doc.thick?.keys ?? [] where !ids.contains(id) { ids.append(id) }
        for id in blastChannelLayerIds where !ids.contains(id) { ids.append(id) }
        if ids.isEmpty {
            lightCaches = [:]
            return layers
        }
        if lightCaches.count > ids.count { lightCaches = lightCaches.filter { ids.contains($0.key) } }
        var out = layers
        for id in ids {
            guard let l = findLayer(out, id)?.layer, l.isPixel else { continue }
            let lit = blastViewLight(id, light.get(id))
            let cache = lightCaches[id] ?? LightCache()
            lightCaches[id] = cache
            let glowed = cache.glow(l.pixelSurface, lit, liveThick?.layerId == id ? liveThick!.channels : blastViewThick(id, doc.thick?.get(id)))
            if glowed !== l.pixelSurface { out = mapLayer(out, id) { $0.withSurface(glowed) } }
            if let lit, let committed = findLayer(doc.layers, id)?.layer, committed.isPixel, let spill = cache.spill(committed.pixelSurface, lit, lightSpills[id] ?? DEFAULT_LIGHT_SPILL) {
                let node = RasterLayer(id: "\(id)::light", name: "\(l.name) light", visible: l.visible, opacity: l.opacity, blend: .mode(.linearDodge), content: .pixel(surface: spill, offset: l.pixelOffset, fillOpacity: nil))
                out = insertAfter(out, id, node)
            }
        }
        return out
    }

    func insertAfter(_ layers: [PaintLayer], _ id: String, _ node: PaintLayer) -> [PaintLayer] {
        if let i = layers.firstIndex(where: { $0.id == id }) { var o = layers; o.insert(node, at: i + 1); return o }
        return layers.map { l in l.children.map { l.withChildren(insertAfter($0, id, node)) } ?? l }
    }

    /// The canvas as canvas-sized RGBA (paper included by default).
    public func compositePixels(paper: Bool? = nil, layerIds: [String]? = nil, wet wetMode: String = "dried", age: Bool? = nil) -> (width: Int, height: Int, data: [UInt8]) {
        let w = doc.canvas.width, h = doc.canvas.height
        let data = createPaintCompositor().composite(renderLayers(paper: paper, layerIds: layerIds, wet: wetMode, age: age), RasterRect(x: 0, y: 0, width: w, height: h), sources())
        return (w, h, data)
    }

    /// The canvas (or some layers), scaled so the longest side is at most `maxSide`.
    public func renderPreview(maxSide: Double, layerIds: [String]? = nil, paper: Bool? = nil, age: Bool? = nil) -> (width: Int, height: Int, data: [UInt8]) {
        let w = doc.canvas.width, h = doc.canvas.height
        let full = createPaintCompositor().composite(renderLayers(paper: paper, layerIds: layerIds, age: age), RasterRect(x: 0, y: 0, width: w, height: h), sources())
        let side = Swift.max(1, JS.round(maxSide))
        let k = Swift.min(1, side / Double(Swift.max(w, h)))
        if k >= 1 { return (w, h, full) }
        let tw = Swift.max(1, Int(JS.round(Double(w) * k))), th = Swift.max(1, Int(JS.round(Double(h) * k)))
        return (tw, th, downsampleRgba(full, w, h, Double(tw), Double(th)))
    }

    /// Only `rect` of the canvas (document pixels, inside the canvas), as `compositePixels` would draw it.
    public func compositePixels(rect: RasterRect, paper: Bool? = nil, layerIds: [String]? = nil, wet wetMode: String = "dried", age: Bool? = nil) throws -> (width: Int, height: Int, data: [UInt8]) {
        let box = try renderRect(rect)
        let data = createPaintCompositor().composite(renderLayers(paper: paper, layerIds: layerIds, wet: wetMode, age: age), box, sources())
        return (box.width, box.height, data)
    }

    /// Only `rect` of the canvas, scaled so the longest side is at most `maxSide` (`renderPreview({ rect })` in TS).
    public func renderPreview(maxSide: Double, rect: RasterRect, layerIds: [String]? = nil, paper: Bool? = nil, age: Bool? = nil) throws -> (width: Int, height: Int, data: [UInt8]) {
        let box = try renderRect(rect)
        let w = box.width, h = box.height
        let full = createPaintCompositor().composite(renderLayers(paper: paper, layerIds: layerIds, age: age), box, sources())
        let side = Swift.max(1, JS.round(maxSide))
        let k = Swift.min(1, side / Double(Swift.max(w, h)))
        if k >= 1 { return (w, h, full) }
        let tw = Swift.max(1, Int(JS.round(Double(w) * k))), th = Swift.max(1, Int(JS.round(Double(h) * k)))
        return (tw, th, downsampleRgba(full, w, h, Double(tw), Double(th)))
    }

    /// `rect` after checking it is whole pixels inside the canvas.
    private func renderRect(_ rect: RasterRect) throws -> RasterRect {
        let width = doc.canvas.width, height = doc.canvas.height
        let x = rect.x, y = rect.y, w = rect.width, h = rect.height
        if w < 1 || h < 1 || x < 0 || y < 0 || x + w > width || y + h > height {
            throw PaintEditorError("rect \(x),\(y) \(w)×\(h) is not inside the \(width)×\(height) canvas; give whole pixels with x, y ≥ 0, width and height ≥ 1, x + width ≤ \(width) and y + height ≤ \(height).")
        }
        return rect
    }

    /// The canvas as PNG bytes (pure Swift, the same bytes as the TS encoder), scaled down by `scale`.
    public func exportPng(scale: Double? = nil, paper: Bool? = nil, age: Bool? = nil) throws -> [UInt8] {
        let full = compositePixels(paper: paper, age: age)
        let s = scale ?? 1
        if !(s > 0 && s <= 1) { throw PaintEditorError("scale \(jsText(s)) is out of range; use above 0 up to 1 (exports never upscale pixels).") }
        if s == 1 { return encodePng(full.width, full.height, full.data) }
        let w = Swift.max(1, Int(JS.round(Double(full.width) * s))), h = Swift.max(1, Int(JS.round(Double(full.height) * s)))
        return encodePng(w, h, downsampleRgba(full.data, full.width, full.height, Double(w), Double(h)))
    }

    // MARK: - Save

    /// The document as JSON with inline PNG data URLs (`toJSON`).
    public func toJSON(strokes withStrokes: Bool = true) -> JSONObject {
        toJSON(strokeLog: withStrokes ? .all : .none)
    }

    /// The document as JSON with inline PNG data URLs, saving the stroke log as `strokeLog` says (`toJSON({ strokes })`).
    public func toJSON(strokeLog: StrokeLogOption) -> JSONObject {
        flushCulturePreview()
        let d = savedDocumentState()
        // Fields this editor does not read go first, as they were read; everything it writes replaces them.
        var out: JSONObject = extensions
        // The marks are complete next to the saved log, unless a layer of an opened document is still
        // unknown (an extension in TS, so it comes before the header).
        out["unloggedComplete"] = savesStrokeLog(d, strokeLog) && openedGaps(d).isEmpty ? .bool(true) : nil
        // Pixel layers' editable strokes (#902) name strokes of the log: only with the log.
        var tails = JSONObject()
        if savesStrokeLog(d, strokeLog) {
            for id in doc.strokeTails?.keys ?? [] {
                if let t = validTail(doc, id), findLayer(d.layers, id) != nil { tails[id] = strokeTailToJSON(t) }
            }
        }
        out["strokeTails"] = tails.isEmpty ? nil : .object(tails)
        let header: JSONObject = [
            "format": .string(PAINT_FORMAT), "version": .number(Double(PAINT_SCHEMA_VERSION)),
            "width": .number(Double(d.canvas.width)), "height": .number(Double(d.canvas.height)), "dpi": .number(d.canvas.dpi),
            "paper": .object(d.paper.json),
            "activeLayerId": d.activeLayerId.map { .string($0) } ?? .null,
        ]
        for (k, v) in header { out[k] = v }
        if let surface = d.surface { out["surface"] = .object(surface.json) }
        if let log = savedStrokeLog(d, strokeLog) { out["strokes"] = log }
        out["guides"] = .object(guides.json)
        out["swatches"] = .array(swatches.map(\.json))
        if let pad = mixingPadJSON() { out["mixingPad"] = pad }
        if let w = wetJSON(d, savesLog: savesStrokeLog(d, strokeLog)) { out["wet"] = w }
        if let events = d.wetEvents, !events.isEmpty { out["wetEvents"] = .array(events.map(\.json)) }
        for (k, v) in thickJSON() { out[k] = v }
        for (k, v) in ferroJSON() { out[k] = v }
        if let portals = d.portals, !portals.isEmpty { out["portals"] = .array(portals.map(\.json)) }
        if let echoes = d.echoes { out["echoes"] = echoes.json }
        if let wells = d.gravityWells, !wells.isEmpty { out["gravityWells"] = .array(wells.map(\.json)) }
        if let undead = d.undead { out["undead"] = undead.json }
        if let shy = d.shy { out["shy"] = shy.json }
        if let infection = d.infection { out["infection"] = infection.json }
        if let elastic = d.elastic { out["elastic"] = elastic.json }
        for (k, v) in culturesJSON(d) { out[k] = v }
        for (k, v) in groundMemoryJSON(d) { out[k] = v }
        if let events = d.paintEvents, !events.isEmpty { out["paintEvents"] = .array(events.map(\.json)) }
        if let o = d.origin, o.x != 0 || o.y != 0 { out["origin"] = pointJSON(Double(o.x), Double(o.y)) }
        if let light = d.light {
            var ext = JSONObject()
            // Wet light is saved dried where it is, as the paint is.
            for (id, t) in light where findLayer(d.layers, id) != nil { if let saved = lightToJSON(wet.bakedLight(id) ?? t) { ext[id] = saved } }
            if !ext.isEmpty { out["light"] = .object(ext) }
        }
        if let live = d.liveStrokes {
            var ext = JSONObject()
            let migrations = BrushMigrations()
            for (id, list) in live where findLayer(d.layers, id) != nil { ext[id] = .array(list.map { strokeToJSON($0, migrations: migrations) }) }
            if !ext.isEmpty { out["liveStrokes"] = .object(ext) }
        }
        // Layers a replay can't rebuild, whatever strokes the document holds now: dual-colour paint
        // added after reopening must not replay them without their pixels (#720).
        let unlogged = (doc.unlogged ?? OrderedMap()).filter { findLayer(d.layers, $0.key) != nil }
        if !unlogged.isEmpty {
            var ext = JSONObject()
            for (id, why) in unlogged { ext[id] = .string(why) }
            out["unlogged"] = .object(ext)
        } else {
            out["unlogged"] = nil
        }
        // The image sources the strokes draw with, bytes included, so replays and repaints match anywhere.
        var sourceIds: [String] = []
        for st in d.strokes + (d.liveStrokes?.values.flatMap { $0 } ?? []) { for id in engineBrushSourceIds(st.brush) where !sourceIds.contains(id) { sourceIds.append(id) } }
        let sources = sourceIds.compactMap { brushSources.source($0) }
        if !sources.isEmpty { out["brushSources"] = .array(sources.map(\.json)) }
        for (k, v) in providerEffectsJSON(d) { out[k] = v }
        for (k, v) in stickersJSON(d) { out[k] = v }
        // Wet paint is dried where it is on save (deterministically).
        let (layers, assets) = serializeLayers(driedLayers(d.layers))
        out["layers"] = .array(layers)
        out["assets"] = .object(assets)
        return out
    }

    /**
     The saved document in the `pixerate.editor-document` envelope (`toEditorDocumentFile(createPaintEditorDocument(controller))`),
     with images kept as asset references in `assets`. Pass the same registry to `openEditorDocument`
     to reopen it, or write the assets with `persistEditorAssets` and read them back with `preloadEditorAssets`.
     */
    public func editorDocument(assets: EditorAssetRegistry = EditorAssetRegistry(), name: String? = nil) -> JSONValue {
        EditorDocumentFile(kind: "paint", formatVersion: 1, name: name, document: externalizeAssets(.object(toJSON()), assets)).json
    }

    /**
     Opens a `pixerate.editor-document` file of kind `paint` (or a raw painting) whose asset
     references are in `assets` (`createPaintEditorDocument(controller, { assets }).loadDocument(input)`).
     Clears the history. Throws `EditorDocumentLoadError` and changes nothing when it does not fit.
     */
    @discardableResult
    public func openEditorDocument(_ input: JSONValue, assets: EditorAssetRegistry) throws -> LoadReport {
        let document = try createPaintEditorDocument(self, assets: assets)
        defer { document.destroy() }
        return try document.loadDocument(input)
    }
}

/// A brush's default colour as #rrggbb for a colour scheme, or nil when it is not a solid colour.
public func brushColourHex(_ value: JSONValue, _ scheme: String) -> String? {
    var v = value
    if let o = value.objectValue, o["type"] == nil, let side = o[scheme == "dark" ? "dark" : "light"] { v = side }
    guard let s = v.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() else { return nil }
    if s.range(of: "^#[0-9a-f]{6}([0-9a-f]{2})?$", options: .regularExpression) != nil { return String(s.prefix(7)) }
    // rgb() / rgba()
    let nums = s.components(separatedBy: CharacterSet(charactersIn: "0123456789.").inverted).filter { !$0.isEmpty }.compactMap(Double.init)
    if s.hasPrefix("rgb"), nums.count >= 3 { return rgbToHex(nums[0], nums[1], nums[2]) }
    return nil
}

/// The paper at one point (`samplePaper`).
public struct PaperSample: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var absorption: Double
    public var permeability: Double
    public var roughness: Double
    public var depth: Double
    /// The paper's colour there #rrggbb.
    public var color: String
    /// How much of each paper region (by index in `paper.regions`) covers the point, 0..1.
    public var regions: [(index: Int, coverage: Double)]

    public static func == (a: PaperSample, b: PaperSample) -> Bool {
        a.x == b.x && a.y == b.y && a.absorption == b.absorption && a.permeability == b.permeability && a.roughness == b.roughness && a.depth == b.depth
            && a.color == b.color && a.regions.map(\.index) == b.regions.map(\.index) && a.regions.map(\.coverage) == b.regions.map(\.coverage)
    }

    /// The sample as JSON, in the TS key order.
    public var json: JSONObject {
        [
            "x": .number(x), "y": .number(y), "absorption": .number(absorption), "permeability": .number(permeability), "roughness": .number(roughness),
            "depth": .number(depth), "color": .string(color),
            "regions": .array(regions.map { .object(["index": .number(Double($0.index)), "coverage": .number($0.coverage)]) }),
        ]
    }
}

/// Refuses paper regions an agent or caller got wrong, before anything changes.
func checkPaperRegions(_ raw: JSONValue) throws {
    guard let list = raw.arrayValue else { throw PaintEditorError("regions must be an array of paper regions ([] removes them all).") }
    if list.count > MAX_PAPER_REGIONS {
        throw PaintEditorError("A paper holds at most \(MAX_PAPER_REGIONS) regions; got \(list.count). Merge regions that set the same values.")
    }
    for (i, r) in list.enumerated() where normalizePaperRegion(r) == nil {
        throw PaintEditorError("Region \(i) changes nothing: give it absorption, permeability, roughness, depth (each 0..1) or a color #rrggbb.")
    }
}
