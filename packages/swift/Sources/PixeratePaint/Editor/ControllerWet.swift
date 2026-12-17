import Foundation
import PixerateCore
import PixerateRaster

/**
 * Wet media, thick paint and light in the controller (`controller.ts`, "Wet media", "Thick paint
 * and light", "Light paint"), with their agent tools (`wet-tools.ts`, `thick-tools.ts`). Settings
 * (wet parameters, flow maps, tilt, lighting, spill) are saved with the document but are not undo
 * steps; drying, wetting the paper, clearing light and flattening relief are.
 */

/// An operation that changes wet paint: the simulation before it (for undo).
struct WetOperation {
    var before: WetSnapshot?
}

/// Checks and fills a spill change; throws a sentence naming the bad field.
func normalizeLightSpill(radius: Double?, strength: Double?, _ base: LightSpill = DEFAULT_LIGHT_SPILL) throws -> LightSpill {
    let radius = radius ?? base.radius
    let strength = strength ?? base.strength
    if !(radius.isFinite && radius >= 0 && radius <= 512) { throw PaintEditorError("radius \(jsText(radius)) is out of range; use 0..512 px (0 turns spill off).") }
    if !(strength.isFinite && strength >= 0 && strength <= 2) { throw PaintEditorError("strength \(jsText(strength)) is out of range; use 0..2.") }
    return LightSpill(radius: radius, strength: strength)
}

extension LightSpill {
    var json: JSONValue { ["radius": .number(radius), "strength": .number(strength)] }
}

extension PaintEditorController {
    // MARK: - Wet history

    /// Keeps the wet snapshots in history within the wet undo memory, dropping the oldest.
    func trimWetHistory() {
        var seen = Set<ObjectIdentifier>()
        var bytes = 0
        for e in Array(undoStack.reversed()) + Array(redoStack.reversed()) {
            guard let w = e.wet, !w.lost else { continue }
            for snap in [w.before, w.after] {
                if let snap, !seen.contains(ObjectIdentifier(snap)) {
                    seen.insert(ObjectIdentifier(snap))
                    bytes += snap.bytes
                }
            }
            if bytes > wet.undoMemory { e.wet = (nil, nil, true) }
        }
    }

    /// Starts an operation that changes wet paint: keeps the simulation as it is now for undo.
    func beginWetOp() {
        if wetOp == nil { wetOp = WetOperation(before: wet.snapshot()) }
    }

    /// Before a non-wet change to layers that hold wet paint: dries them first, in the same undo step. Returns the ids dried.
    @discardableResult
    func dryLayersFirst(_ ids: [String]) -> [String] {
        let wetIds = ids.filter { wet.wetLayerIds().contains($0) }
        if wetIds.isEmpty { return [] }
        beginWetOp()
        for id in wetIds {
            finishWetMutationsOnDry(id)
            _ = try? wet.dry(id)
        }
        logWet("dry", layerId: wetIds.joined(separator: ","))
        if let k = pendingWetEvents.last?.key { preludeDry.insert(k) }
        return wetIds
    }

    /// Records a wet event (for replays) for the document being built.
    func logWet(_ kind: String, layerId: String? = nil, data: JSONValue? = nil, at: Int? = nil) {
        pendingWetEvents.append(WetEvent(clock: wet.clock, at: at ?? doc.strokes.count, kind: kind, layerId: layerId, data: data))
    }

    /// The document with the pending wet events appended.
    func withWetEvents(_ d: PaintDocumentState) -> PaintDocumentState {
        if pendingWetEvents.isEmpty { return d }
        let events = (d.wetEvents ?? []) + pendingWetEvents
        pendingWetEvents = []
        return d.with { $0.wetEvents = events }
    }

    /// Records a settings change as a wet event (not an undo step).
    func recordWetSetting(_ kind: String, layerId: String? = nil, data: JSONValue? = nil) {
        let d = doc
        doc = d.with { $0.wetEvents = (d.wetEvents ?? []) + [WetEvent(clock: wet.clock, at: d.strokes.count, kind: kind, layerId: layerId, data: data)] }
    }

    func wetLayer(_ layerId: String?, _ what: String) throws -> PaintLayer {
        guard let id = layerId ?? doc.activeLayerId else { throw PaintEditorError("There is no active layer to \(what); pass layerId (list_layers).") }
        let l = try requireLayer(id)
        if !l.isPixel { throw PaintEditorError("Layer \"\(l.name)\" is a group; \(what) a pixel layer inside it.") }
        return l
    }

    func checkRect(_ raw: JSONValue?) throws -> RasterRect? {
        guard let o = raw?.objectValue else { return nil }
        let v = [o["x"]?.numberValue, o["y"]?.numberValue, o["width"]?.numberValue, o["height"]?.numberValue]
        guard let x = v[0], let y = v[1], let w = v[2], let h = v[3], x.isFinite, y.isFinite, w.isFinite, h.isFinite, w > 0, h > 0 else {
            throw PaintEditorError("rect needs finite x, y and a width and height above 0 (document pixels).")
        }
        let r = RasterRect(x: Int(JS.floor(x)), y: Int(JS.floor(y)), width: Int(JS.ceil(w)), height: Int(JS.ceil(h)))
        let cw = doc.canvas.width, ch = doc.canvas.height
        if r.x >= cw || r.y >= ch || r.x + r.width <= 0 || r.y + r.height <= 0 { throw PaintEditorError("rect is outside the \(cw)×\(ch) canvas.") }
        return r
    }

    // MARK: - Wet media

    /// Wet media as panels show it (`getState().wet`).
    public var wetStateInfo: JSONObject {
        var o: JSONObject = [
            "layerIds": .array(wet.wetLayerIds().map { .string($0) }), "wet": .bool(wet.isWet()), "paused": .bool(wet.paused), "overlay": .bool(wet.overlay),
            "instantDry": .bool(wet.instantDry), "speed": .number(wet.speed), "clock": .number(Double(wet.clock)), "tilt": wet.tilt.json,
        ]
        if wet.tiltBias.angle != 0 {
            o["surfaceTilt"] = wet.tiltBias.json
            o["effectiveTilt"] = wet.effectiveTilt.json
        }
        if let f = wet.surfaceFlow { o["surfaceFlow"] = f.json }
        if let t = wet.surfaceTerrain { o["surfaceTerrain"] = t.json }
        if let m = wet.surfaceMagnets { o["surfaceMagnetism"] = .number(m.magnetism) }
        if let k = wet.surfaceClock { o["surfaceClock"] = ["rate": .number(k.rate), "drink": .number(k.drink)] }
        if let w = wet.surfaceWater { o["surfaceWater"] = ["viscosity": .number(w.viscosity), "evaporation": .number(w.evaporation)] }
        o["gpu"] = .string(wet.gpuMode)
        o["gpuActive"] = false
        return o
    }

    /// The water follows the surface's tilt bias and magnetism (#963), current and terrain (#962), and clock (#965) through every change, undo and load included.
    func syncSurfaceTilt() {
        // Not during init: the wet layers come after the first emit.
        guard let wet = self.wet else { return }
        let settings = doc.surface?.rules["settings"]?.objectValue
        let bias = settings?["tilt"]?.objectValue
        let flow = settings?["flow"]?.objectValue
        let terrain = settings?["terrain"]?.objectValue
        let magnetism = settings?["magnetism"]?.objectValue?["strength"]?.numberValue
        let clock = settings?["clock"]?.objectValue
        let water = settings?["water"]?.objectValue
        if wet.tiltBias.angle == 0 && wet.surfaceFlow == nil && wet.surfaceTerrain == nil && wet.surfaceMagnets == nil && wet.surfaceClock == nil && wet.surfaceWater == nil && bias == nil && flow == nil && terrain == nil && magnetism == nil && clock == nil && water == nil { return }
        wet.setTiltBias(bias.map { WetTilt(angle: $0["angle"]?.numberValue ?? 0, direction: $0["direction"]?.numberValue ?? 0) })
        wet.setSurfaceTerrain(terrain.map { normalizeTerrain($0) })
        wet.setSurfaceClock(clock.map { (rate: $0["rate"]?.numberValue ?? 1, drink: $0["drink"]?.numberValue ?? 0) })
        wet.setSurfaceWater(water.map { (viscosity: $0["viscosity"]?.numberValue ?? 1, evaporation: $0["evaporation"]?.numberValue ?? 1) })
        wet.setSurfaceMagnets(magnetism.map { m in (magnetism: m, magnets: (doc.magnets ?? []).map { WetMagnetPull(x: $0.x, y: $0.y, strength: $0.strength, radius: $0.radius) }) })
        wet.setSurfaceFlow(flow.map { normalizeFlow($0) })
    }

    /// Wet media as panels and tools show it, with each wet layer's state.
    public func wetState() -> JSONObject {
        var o = wetStateInfo
        o["layers"] = .array(wet.wetLayerIds().map { wet.info($0).json })
        let backend = wet.backend()
        o["backend"] = backend?.json ?? .null
        o["message"] = backend?.message.map { .string($0) } ?? .null
        o["engine"] = wet.engineInfo().json
        return o
    }

    /// One layer's wet settings and state.
    public func wetLayerInfo(_ layerId: String? = nil) throws -> WetLayerInfo {
        wet.info(try wetLayer(layerId, "read the wet paint of").id)
    }

    /// One layer's wet settings without scanning live tile statistics.
    public func wetLayerSettings(_ layerId: String? = nil) -> WetLayerSettings? {
        guard let l = try? wetLayer(layerId, "read the wet settings of") else { return nil }
        return wet.settingsOf(l.id)
    }

    /**
     * Lets wet paint flow with the wall clock: call every frame with the time in ms. Steps at the
     * wet speed unless paused. Returns the steps run (the view redraws the tiles that changed).
     */
    @discardableResult
    public func tickWet(_ now: Double, maxSteps: Int = 8) -> Int {
        tickMutations(now)
        return wet.tick(now, maxSteps: maxSteps)
    }

    /// Lets the CPU engine run alone (`off`) or lets Metal shade large wet areas (`auto`). Not an undo step.
    public func setWetEngine(gpu: String?, minTiles: Int?) throws -> WetEngineInfo {
        let g = gpu ?? wet.gpuMode
        if !WET_GPU_MODES.contains(g) { throw PaintEditorError("gpu must be auto or off, not \(JSONValue.string(g).stringified()).") }
        if let m = minTiles, !(m >= 1 && m <= 1024) { throw PaintEditorError("minTiles \(m) is out of range; use 1..1024 tiles of 256 px.") }
        let info = wet.setGpu(g, minTiles: minTiles)
        emit()
        return info
    }

    /// Lets the paint flow for `steps` simulation steps now (or `seconds` at the wet speed). Not an undo step.
    public func advanceWet(steps: Int?, seconds: Double?) throws -> JSONObject {
        // A surface clock (#965) runs wet time faster or slower on its ground: seconds become more or fewer steps.
        let n = steps ?? Int(JS.round((seconds ?? 1) * wet.stepRate))
        if !(n >= 0 && n <= 100000) { throw PaintEditorError("steps \(n) is out of range; use 0..100000 (or seconds).") }
        let run = wet.advance(n)
        let sec = seconds ?? Double(n) / wet.stepRate
        if sec > 0 { advanceMutations(sec) }
        emit()
        let st = wetState()
        return ["steps": .number(Double(run)), "clock": st["clock"]!, "stillWet": st["wet"]!, "layers": st["layers"]!]
    }

    /// Dries wet paint at once (one undo step), on one layer or all, optionally only inside `rect`.
    public func dryPaint(layerId: String? = nil, rect rawRect: JSONValue? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before drying.") }
        if let layerId { _ = try wetLayer(layerId, "dry") }
        let rect = try checkRect(rawRect)
        let ids = layerId.map { id in wet.wetLayerIds().filter { $0 == id } } ?? wet.wetLayerIds()
        if ids.isEmpty { return ["dried": [], "stillWet": .bool(wet.isWet())] }
        let before = doc
        beginWetOp()
        var dried: [JSONValue] = []
        for id in ids {
            if rect == nil { finishWetMutationsOnDry(id) }
            for d in try wet.dry(id, rect) { dried.append(["layerId": .string(d.layerId), "bounds": rectJSON(d.bounds)]) }
        }
        logWet("dry", layerId: layerId, data: rect.map { $0.json })
        commit("Dry paint", withWetEvents(doc), before: before)
        return ["dried": .array(dried), "stillWet": .bool(wet.isWet())]
    }

    /// Pre-wets the paper over `rect` (default the canvas) by `amount` 0..1 on a layer (one undo step).
    public func wetPaper(layerId: String? = nil, rect rawRect: JSONValue? = nil, amount amountIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before wetting the paper.") }
        let l = try wetLayer(layerId, "wet the paper of")
        if isLayerLocked(l.locks, .pixels) { throw PaintEditorError("Layer \"\(l.name)\" has its pixels locked; unlock it first.") }
        let amount = amountIn ?? 1
        if !(amount > 0 && amount <= 1) { throw PaintEditorError("amount \(jsText(amount)) is out of range; use above 0 up to 1.") }
        let rect = try checkRect(rawRect) ?? RasterRect(x: 0, y: 0, width: doc.canvas.width, height: doc.canvas.height)
        if !wet.wetLayerIds().contains(l.id) && wet.wetLayerIds().count >= MAX_WET_LANES { throw PaintEditorError("At most \(MAX_WET_LANES) layers can hold wet paint at once; dry one first (dry_paint).") }
        let before = doc
        beginWetOp()
        let world = try wet.ensureLane(l.id)
        try world.wetPaper(l.id, rect, nil, amount: amount)
        wet.syncDisplaysGpu()
        logWet("wet-paper", layerId: l.id, data: ["rect": rect.json, "amount": .number(amount)])
        commit("Wet paper", withWetEvents(doc), before: before)
        return ["layerId": .string(l.id), "rect": rect.json, "wet": .bool(wet.isWet(l.id))]
    }

    /// A layer in the wet world (`ensureLane`), with its pixels moved into canvas space first.
    func moveIntoCanvasSpace(_ l: PaintLayer, medium: String? = nil) throws -> WetWorld {
        if !wet.wetLayerIds().contains(l.id), l.pixelOffset.x != 0 || l.pixelOffset.y != 0 {
            let moved = l.withSurface(translateSurface(l.pixelSurface, Double(l.pixelOffset.x), Double(l.pixelOffset.y)), offset: LayerOffset(x: 0, y: 0))
            doc = doc.with { $0.layers = mapLayer(doc.layers, l.id) { _ in moved } }
        }
        return try wet.ensureLane(l.id, medium)
    }

    /// Changes a layer's wet settings. Saved with the document, not an undo step.
    public func setWetParams(_ layerId: String?, _ update: JSONObject) throws -> WetParams {
        let l = try wetLayer(layerId, "change the wet settings of")
        if let held = heldEvaporation[l.id] {
            var merged = wet.info(l.id).params.json.objectValue ?? [:]
            merged["evaporation"] = .number(held)
            for (k, v) in update { merged[k] = v }
            let intended = normalizeWetParams(merged)
            heldEvaporation[l.id] = intended.evaporation
            var heldUpdate = update
            heldUpdate["evaporation"] = .number(0)
            _ = try wet.setParams(l.id, heldUpdate)
            recordWetSetting("params", layerId: l.id, data: intended.json)
            emit()
            return intended
        }
        let params = try wet.setParams(l.id, update)
        recordWetSetting("params", layerId: l.id, data: params.json)
        emit()
        return params
    }

    /// Sets a layer's flow map. Saved with the document, not an undo step.
    public func setFlowMap(_ layerId: String?, _ update: JSONObject) throws -> WetFlowSpec {
        let l = try wetLayer(layerId, "set the flow map of")
        let flow = try wet.setFlow(l.id, update)
        recordWetSetting("flow", layerId: l.id, data: flow.json)
        emit()
        return flow
    }

    /// Tilts the canvas. Saved with the document, not an undo step.
    public func setCanvasTilt(angle: Double?, direction: Double?) throws -> WetTilt {
        if let a = angle, !(a >= 0 && a <= 90) { throw PaintEditorError("angle \(jsText(a)) is out of range; use 0 (flat) .. 90 (upright) degrees.") }
        let tilt = wet.setTilt(angle: angle, direction: direction)
        recordWetSetting("tilt", data: tilt.json)
        emit()
        return tilt
    }

    /// Stops (or restarts) time: paused paint stays wet. Editor state.
    @discardableResult
    public func setWetPaused(_ paused: Bool) -> Bool {
        wet.paused = paused
        emit()
        return paused
    }

    /// Simulation steps per second while time runs (1..2000; default 120). Editor state.
    @discardableResult
    public func setWetSpeed(_ speed: Double) throws -> Double {
        if !(speed >= 1 && speed <= 2000) { throw PaintEditorError("speed \(jsText(speed)) is out of range; use 1..2000 steps per second.") }
        wet.speed = speed
        emit()
        return speed
    }

    /// Wet strokes dry as soon as they end (each stroke still one undo step). Editor state.
    @discardableResult
    public func setInstantDry(_ on: Bool) -> Bool {
        wet.instantDry = on
        emit()
        return on
    }

    /// Shows or hides the water overlay (view only).
    @discardableResult
    public func setWaterOverlay(_ visible: Bool) -> Bool {
        wet.overlay = visible
        emit()
        return visible
    }

    /// The water overlay's tiles over a document rectangle (RGBA, view only).
    public func waterOverlayTiles(_ rect: RasterRect) -> [(tx: Int, ty: Int, data: [UInt8])] { wet.waterOverlay(rect) }

    func layerLivePatternsInfo(_ layerId: String) -> JSONObject {
        let info = wet.info(layerId)
        let stats = wet.livePatternStats(layerId)
        return [
            "layerId": .string(layerId),
            "wet": .bool(info.wet),
            "wetCells": .number(Double(info.wetCells)),
            "wetBounds": rectJSON(info.wetBounds),
            "enabled": .bool(stats.enabled),
            "settings": stats.settings.json,
            "activeTiles": .number(Double(stats.activeTiles)),
            "patternCells": .number(Double(stats.patternCells)),
            "wetPatternCells": .number(Double(stats.wetPatternCells)),
            "meanV": .number(stats.meanV),
            "maxV": .number(stats.maxV),
            "bounds": rectJSON(stats.bounds),
        ]
    }

    func checkLivePatternsInput(_ input: JSONObject) throws -> JSONObject {
        var out = JSONObject()
        if let pat = input["pattern"] {
            guard let s = pat.stringValue, LIVE_PATTERN_KINDS.contains(s) else {
                throw PaintEditorError("pattern must be one of \(LIVE_PATTERN_KINDS.joined(separator: ", ")), not \(pat.stringified()).")
            }
            out["pattern"] = .string(s)
        }
        if let feed = input["feed"]?.numberValue {
            if !(feed.isFinite && feed >= 0.005 && feed <= 0.1) { throw PaintEditorError("feed \(jsText(feed)) is out of range; use 0.005..0.1.") }
            out["feed"] = .number(feed)
        }
        if let kill = input["kill"]?.numberValue {
            if !(kill.isFinite && kill >= 0.02 && kill <= 0.08) { throw PaintEditorError("kill \(jsText(kill)) is out of range; use 0.02..0.08.") }
            out["kill"] = .number(kill)
        }
        if let scale = input["scale"]?.numberValue {
            if !(scale.isFinite && scale >= 0.25 && scale <= 4) { throw PaintEditorError("scale \(jsText(scale)) is out of range; use 0.25..4.") }
            out["scale"] = .number(scale)
        }
        if let contrast = input["contrast"]?.numberValue {
            if !(contrast.isFinite && contrast >= 0 && contrast <= 2) { throw PaintEditorError("contrast \(jsText(contrast)) is out of range; use 0..2.") }
            out["contrast"] = .number(contrast)
        }
        if let sc = input["secondColor"] {
            if sc == .null { out["secondColor"] = .null }
            else { out["secondColor"] = .string(try parseColor(sc, "secondColor")) }
        }
        if let relief = input["relief"]?.numberValue {
            if !(relief.isFinite && relief >= 0 && relief <= 1) { throw PaintEditorError("relief \(jsText(relief)) is out of range; use 0..1.") }
            out["relief"] = .number(relief)
        }
        return out
    }

    /// Reads a layer's Gray-Scott reaction-diffusion live patterns (`layerId`, default the active layer),
    /// plus all layers with wet paint or live patterns and the built-in Pearson presets.
    public func getLivePatterns(layerId: String? = nil) throws -> JSONObject {
        let l = try wetLayer(layerId, "read the live patterns of")
        let primary = layerLivePatternsInfo(l.id)
        var ids: [String] = []
        func addId(_ id: String) { if !ids.contains(id) { ids.append(id) } }
        addId(l.id)
        for id in wet.wetLayerIds() { addId(id) }
        for (id, f) in wet.patterns where (f.enabled || !f.tiles.isEmpty) && findLayer(doc.layers, id) != nil { addId(id) }
        for (id, s) in wet.settings where s.livePatterns != nil && findLayer(doc.layers, id) != nil { addId(id) }
        let layers: [JSONValue] = ids.map { id in .object(id == l.id ? primary : layerLivePatternsInfo(id)) }
        var presets = JSONObject()
        for k in LIVE_PATTERN_KINDS {
            if let p = LIVE_PATTERN_PRESETS[k] { presets[k] = p.json }
        }
        var out = primary
        out["layers"] = .array(layers)
        out["presets"] = .object(presets)
        out["brushPresets"] = .array(["turing-wash", "coral-ink"])
        return out
    }

    /// Configures a layer's Gray-Scott reaction-diffusion live patterns (or clears them with `enabled: false`). One undo step.
    public func setLivePatterns(_ layerId: String?, _ update: JSONObject) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before changing live patterns.") }
        let l = try wetLayer(layerId, "set the live patterns of")
        if isLayerLocked(l.locks, .pixels) { throw PaintEditorError("Layer \"\(l.name)\" has its pixels locked; unlock it first.") }
        if let en = update["enabled"], en.boolValue == nil { throw PaintEditorError("enabled must be true or false.") }
        let enabled = update["enabled"]?.boolValue ?? true
        let checked = try checkLivePatternsInput(update)
        let before = doc
        beginWetOp()
        let next = try wet.setLivePatterns(l.id, enabled ? checked : nil)
        logWet("live-patterns", layerId: l.id, data: next?.json ?? .null)
        commit("Live patterns", withWetEvents(doc), before: before)
        return layerLivePatternsInfo(l.id)
    }

    /// Seeds Gray-Scott reaction-diffusion activator (`V`) discs into a layer's live-pattern field. One undo step.
    public func seedLivePatterns(_ args: JSONObject) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before seeding live patterns.") }
        let l = try wetLayer(args["layerId"]?.stringValue, "seed live patterns on")
        if isLayerLocked(l.locks, .pixels) { throw PaintEditorError("Layer \"\(l.name)\" has its pixels locked; unlock it first.") }
        guard let rawPoints = args["points"]?.arrayValue, !rawPoints.isEmpty else {
            throw PaintEditorError("points is empty; give at least one {x, y} in document pixels.")
        }
        let width = Double(doc.canvas.width), height = Double(doc.canvas.height)
        var points: [(x: Double, y: Double, strength: Double?)] = []
        var pointsJSON: [JSONValue] = []
        for (i, item) in rawPoints.enumerated() {
            guard let o = item.objectValue, let x = o["x"]?.numberValue, let y = o["y"]?.numberValue, x.isFinite, y.isFinite else {
                throw PaintEditorError("points[\(i)] needs finite x and y in document pixels.")
            }
            if x < 0 || y < 0 || x >= width || y >= height {
                throw PaintEditorError("points[\(i)] (\(jsText(x)), \(jsText(y))) is outside the \(doc.canvas.width)×\(doc.canvas.height) canvas.")
            }
            var strength: Double? = nil
            if let st = o["strength"]?.numberValue {
                if !(st.isFinite && st > 0 && st <= 1) {
                    throw PaintEditorError("points[\(i)].strength \(jsText(st)) is out of range; use above 0 up to 1.")
                }
                strength = st
            }
            points.append((x: x, y: y, strength: strength))
            var pj: JSONObject = ["x": .number(x), "y": .number(y)]
            if let strength { pj["strength"] = .number(strength) }
            pointsJSON.append(.object(pj))
        }
        let radius = args["radius"]?.numberValue ?? 16
        if !(radius.isFinite && radius >= 1 && radius <= 512) {
            throw PaintEditorError("radius \(jsText(radius)) is out of range; use 1..512 px.")
        }
        let seed: Int
        if let rawSeed = args["seed"]?.numberValue {
            if !rawSeed.isFinite || rawSeed.rounded(.towardZero) != rawSeed || rawSeed < 0 {
                throw PaintEditorError("seed \(jsText(rawSeed)) must be a whole number of 0 or more.")
            }
            seed = Int(rawSeed)
        } else {
            seed = Int(PixerateRandom.mix32(UInt32(truncatingIfNeeded: seedCounter &* 0x9E37_79B1)) & 0x7FFF_FFFF)
            seedCounter += 1
        }
        let settingKeys = ["pattern", "feed", "kill", "scale", "contrast", "secondColor", "relief"]
        let hasSettings = settingKeys.contains { args[$0] != nil }
        let settings = hasSettings ? try checkLivePatternsInput(args) : nil
        let before = doc
        beginWetOp()
        let res = try wet.seedLivePatterns(l.id, points: points, radius: radius, seed: seed, settings: settings)
        var logData: JSONObject = ["points": .array(pointsJSON), "radius": .number(radius), "seed": .number(Double(seed))]
        if let settings { logData["settings"] = .object(settings) }
        logWet("seed-live-patterns", layerId: l.id, data: .object(logData))
        commit("Seed live patterns", withWetEvents(doc), before: before)
        var out = layerLivePatternsInfo(l.id)
        out["seededCells"] = .number(Double(res.seededCells))
        return out
    }

    /**
     * The layers with every wet layer dried where it is (what saving and exporting see). With
     * `scheme` (`layers` came from the view), a layer the scheme's replay shows dries as the replay does.
     */
    func driedLayers(_ layers: [PaintLayer], scheme: Bool = false) -> [PaintLayer] {
        let replay = scheme ? shownSchemeReplay() : nil
        let replayed = replay.map { _ in schemeNeeds().replay } ?? []
        var out = layers
        for id in replayed {
            if let baked = replay!.bakedSurface(id), findLayer(out, id) != nil { out = mapLayer(out, id) { $0.withSurface(baked) } }
        }
        let ids = wet.wetLayerIds().filter { !replayed.contains($0) }
        if ids.isEmpty { return out }
        for id in ids {
            if let baked = wet.bakedSurface(id), findLayer(out, id) != nil { out = mapLayer(out, id) { $0.withSurface(baked) } }
        }
        return out
    }

    /// Wet settings saved with the document (nil when they are all defaults), with the wet clock
    /// (`clock`) whenever the saved log has wet paint, or the clock is past the latest one it records:
    /// a reader's replay steps to it, and the check of an opened document compares wet areas at it
    /// exactly (`wetJSON`, #883).
    func wetJSON(_ d: PaintDocumentState, savesLog: Bool) -> JSONValue? {
        let logged = loggedWetClock(strokes: savesLog ? d.strokes : [], wetEvents: d.wetEvents)
        let wetLog = savesLog ? hasWetLog(d) : !(d.wetEvents ?? []).isEmpty
        let clock: Int? = wetLog || wet.clock > logged ? wet.clock : nil
        var layers = JSONObject()
        for (id, s) in wet.settings where findLayer(doc.layers, id) != nil {
            var params = s.params
            if let held = heldEvaporation[id] { params.evaporation = held }
            var entry: JSONObject = ["params": params.json, "flow": s.flow.json]
            let ghost = wet.world?.hasLane(id) == true ? wet.world?.getGhost(id) : s.ghost
            if let ghost, ghost.trigger != "agent" { entry["ghost"] = ghost.json }
            if let lp = s.livePatterns { entry["livePatterns"] = lp.json }
            layers[id] = .object(entry)
        }
        if layers.isEmpty && wet.tilt.angle == 0 && clock == nil { return nil }
        var out: JSONObject = ["tilt": wet.tilt.json, "layers": .object(layers)]
        if let clock { out["clock"] = .number(Double(clock)) }
        return .object(out)
    }
}

/// A whole count from a saved number, kept inside the range `Int` holds.
private func savedCount(_ v: Double) -> Int { Int(Swift.min(9.007199254740991e15, Swift.max(-9.007199254740991e15, JS.round(v)))) }

/// A saved wet layer's ghost paint (`readWetGhost`), or nil when it is not one or has faded.
func readWetGhost(_ raw: JSONValue?) -> WetGhostState? {
    guard let g = raw?.objectValue, let arr = g["pigment"]?.arrayValue, arr.count == 4 else { return nil }
    let pigment = arr.compactMap(\.finite)
    guard pigment.count == 4 else { return nil }
    let remaining = g["remaining"]?.finite.map { Swift.max(0, savedCount($0)) } ?? 0
    if remaining <= 0 { return nil }
    let total = g["total"]?.finite.map { Swift.max(1, savedCount($0)) } ?? remaining
    let linger = g["linger"]?.finite.map { Swift.max(0.5, Swift.min(60, $0)) } ?? 4
    return WetGhostState(pigment: pigment, remaining: remaining, total: total, linger: linger)
}

extension PaintEditorController {

    // MARK: - Light paint

    /// A layer's light paint: whether it has any, where (document pixels), its brightest value and its spill.
    public func lightOf(_ layerId: String? = nil) throws -> JSONObject {
        let l = try wetLayer(layerId, "read the light of")
        let info = lightInfo(doc.light?.get(l.id))
        let bounds = info.bounds.map { RasterRect(x: $0.x + l.pixelOffset.x, y: $0.y + l.pixelOffset.y, width: $0.width, height: $0.height) }
        return ["layerId": .string(l.id), "hasLight": .bool(info.peak > 0), "bounds": rectJSON(bounds), "peak": .number(Double(info.peak)), "spill": (lightSpills[l.id] ?? DEFAULT_LIGHT_SPILL).json]
    }

    /// How far a layer's light spills and how strongly. Saved with the document, not an undo step.
    public func setLightSpill(_ layerId: String?, radius: Double?, strength: Double?) throws -> LightSpill {
        let l = try wetLayer(layerId, "set the light spill of")
        let spill = try normalizeLightSpill(radius: radius, strength: strength, lightSpills[l.id] ?? DEFAULT_LIGHT_SPILL)
        lightSpills[l.id] = spill
        emit()
        return spill
    }

    /// Takes a layer's light away; its paint keeps its colour. One undo step.
    public func clearLight(_ layerId: String? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before clearing light.") }
        let l = try paintTarget(layerId, "clear the light of")
        // Wet light lives in the simulation: the paint dries first (in the same undo step).
        if wet.bakedLight(l.id) != nil { dryLayersFirst([l.id]) }
        guard doc.light?.get(l.id) != nil else { return ["layerId": .string(l.id), "cleared": false] }
        commit("Clear light", doc.with { $0.removingLight([l.id]) })
        return ["layerId": .string(l.id), "cleared": true]
    }

    // MARK: - Thick paint

    private func validatePointLightPatch(x: Double?, y: Double?, z: Double?, color: String?, intensity: Double?, radius: Double?) throws {
        if let x, !x.isFinite { throw PaintEditorError("x \(jsText(x)) must be a finite coordinate.") }
        if let y, !y.isFinite { throw PaintEditorError("y \(jsText(y)) must be a finite coordinate.") }
        if let z, !(z.isFinite && z >= 12 && z <= 1000) { throw PaintEditorError("z \(jsText(z)) is out of range; use 12..1000 px.") }
        if let intensity, !(intensity.isFinite && intensity >= 0 && intensity <= 4) { throw PaintEditorError("intensity \(jsText(intensity)) is out of range; use 0..4.") }
        if let radius, !(radius.isFinite && radius >= 16 && radius <= 4096) { throw PaintEditorError("radius \(jsText(radius)) is out of range; use 16..4096 px.") }
        if let color, parseHexColour(color) == nil { throw PaintEditorError("point light color is \(JSONValue.string(color).stringified()); use #rrggbb, e.g. \"#fff5e6\".") }
    }

    /// Moves the light (thick paint and metallic paper are relit). Saved with the document, not an undo step.
    public func setLighting(azimuth: Double?, elevation: Double?, relief: Double?, emissiveCast: Double? = nil, point: PaintPointLight? = nil, clearPoint: Bool = false) throws -> PaintLighting {
        if let e = elevation, !(e >= 5 && e <= 90) { throw PaintEditorError("elevation \(jsText(e)) is out of range; use 5..90 degrees.") }
        if let r = relief, !(r >= 0 && r <= 1) { throw PaintEditorError("relief \(jsText(r)) is out of range; use 0..1.") }
        if let em = emissiveCast, !(em.isFinite && em >= 0 && em <= 1) { throw PaintEditorError("emissiveCast \(jsText(em)) is out of range; use 0..1.") }
        if let pt = point {
            try validatePointLightPatch(x: pt.x, y: pt.y, z: pt.z, color: pt.color, intensity: pt.intensity, radius: pt.radius)
        }
        lighting = normalizeLighting(azimuth: azimuth, elevation: elevation, relief: relief, emissiveCast: emissiveCast, point: point, clearPoint: clearPoint, lighting)
        return lighting
    }

    /// Places or moves the scene's 3D movable point light source in canvas pixels. Saved with the document, not an undo step.
    public func setPointLight(x: Double?, y: Double?, z: Double? = nil, color: String? = nil, intensity: Double? = nil, radius: Double? = nil) throws -> PaintLighting {
        try validatePointLightPatch(x: x, y: y, z: z, color: color, intensity: intensity, radius: radius)
        let fallback = lighting.point ?? PaintPointLight(x: Double(doc.canvas.width / 2), y: Double(doc.canvas.height / 2))
        let nextPt = normalizePointLight(x: x, y: y, z: z, color: color, intensity: intensity, radius: radius, fallback)
        lighting = normalizeLighting(azimuth: nil, elevation: nil, relief: nil, emissiveCast: nil, point: nextPt, clearPoint: false, lighting)
        return lighting
    }

    /// Removes the movable point light source, returning to global directional lighting only. Saved with the document, not an undo step.
    public func clearPointLight() -> PaintLighting {
        lighting = normalizeLighting(azimuth: nil, elevation: nil, relief: nil, emissiveCast: nil, point: nil, clearPoint: true, lighting)
        return lighting
    }

    /// Extracts up to 16 clustered point emitters from visible layers carrying light paint (`doc.light`, live stroke, and blast view animation when `view` is true).
    public func extractSceneLightEmitters(_ layers: [PaintLayer]? = nil, view: Bool = false) -> [LightEmitter] {
        let lightMap = doc.light ?? OrderedMap()
        let liveLight = view ? liveStroke : nil
        var collected: [LightEmitterLayerInput] = []
        func visit(_ list: [PaintLayer], _ parentOpacity: Double) {
            for layer in list {
                if !layer.visible || layer.opacity <= 0 { continue }
                let op = parentOpacity * layer.opacity
                if let children = layer.children {
                    visit(children, op)
                } else if layer.isPixel, !layer.pixelSurface.tiles.isEmpty {
                    let liveSurf = (liveLight?.open == true && liveLight?.shown.layerId == layer.id) ? liveLight?.shown.currentLight() : nil
                    let viewSurf = view ? blastViewLight(layer.id, lightMap.get(layer.id)) : lightMap.get(layer.id)
                    if let lSurf = liveSurf ?? viewSurf, !lSurf.tiles.isEmpty {
                        collected.append(LightEmitterLayerInput(layerId: layer.id, surface: layer.pixelSurface, light: lSurf, offset: layer.pixelOffset, opacity: op))
                    }
                }
            }
        }
        visit(layers ?? (view ? currentLayers() : doc.layers), 1.0)
        var surfaces: [ObjectIdentifier] = []
        var scalars: [Double] = [Double(doc.canvas.width), Double(doc.canvas.height)]
        var layerIds: [String] = []
        var keep: [TiledSurface] = []
        for c in collected {
            surfaces.append(ObjectIdentifier(c.surface))
            surfaces.append(ObjectIdentifier(c.light))
            keep.append(c.surface)
            keep.append(c.light)
            layerIds.append(c.layerId)
            scalars.append(Double(c.offset.x))
            scalars.append(Double(c.offset.y))
            scalars.append(c.opacity)
        }
        if let cached = emitterCache, cached.surfaces == surfaces, cached.scalars == scalars, cached.layerIds == layerIds {
            return cached.emitters
        }
        let emitters = extractLightEmitters(doc.canvas.width, doc.canvas.height, collected)
        emitterCache = (surfaces, scalars, layerIds, keep, emitters)
        return emitters
    }

    /// Current localized scene lights (`get_light_emitters`).
    public func getLightEmitters() -> JSONObject {
        let emitters = extractSceneLightEmitters(doc.layers)
        return [
            "emissiveCast": .number(lighting.emissiveCast ?? 0),
            "point": lighting.point?.json ?? .null,
            "emitters": .array(emitters.map { em in
                [
                    "x": .number(em.x),
                    "y": .number(em.y),
                    "z": .number(em.z),
                    "radius": .number(em.radius),
                    "color": .string(em.hex),
                    "intensity": .number(em.intensity),
                    "layerId": .string(em.layerId),
                ]
            }),
        ]
    }

    /// The current viewer tilt for thin-film iridescence and specular highlights.
    public func getViewTilt() -> PaintViewTilt { viewTilt }

    /// Tilts the viewer angle (`-1..1` on each axis). View state only (not saved with the document or an undo step).
    public func setViewTilt(x: Double?, y: Double?) throws -> PaintViewTilt {
        if let x, !(x.isFinite && x >= -1 && x <= 1) { throw PaintEditorError("x \(jsText(x)) is out of range; use -1..1.") }
        if let y, !(y.isFinite && y >= -1 && y <= 1) { throw PaintEditorError("y \(jsText(y)) is out of range; use -1..1.") }
        viewTilt = normalizeViewTilt(x: x, y: y, viewTilt)
        return viewTilt
    }

    /// A layer's relief: where it is and its highest point (0..255); nil when it has none.
    public func reliefOf(_ layerId: String? = nil) throws -> (layerId: String, bounds: RasterRect?, maxHeight: Int)? {
        guard let id = layerId ?? doc.activeLayerId else { return nil }
        _ = try requireLayer(id)
        guard let ch = doc.thick?.get(id) else { return nil }
        let r = reliefInfo(ch)
        return (id, r.bounds, r.maxHeight)
    }

    /// Flattens a layer's thick paint (its colour stays; the relief and material go). One undo step.
    public func flattenRelief(_ layerId: String? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before flattening.") }
        let l = try paintTarget(layerId, "flatten")
        guard doc.thick?.get(l.id) != nil else { return ["layerId": .string(l.id), "flattened": false] }
        commit("Flatten relief", withPaintEvent(doc.with { $0.removingThick([l.id]) }, kind: "flatten", layerId: l.id))
        return ["layerId": .string(l.id), "flattened": true]
    }

    /// The layers with thick paint, ferrofluid spikes and craquelure crack relief lit.
    func litLayers(_ layers: [PaintLayer], liveThick: (layerId: String, channels: ThickChannels)? = nil, liveFerro: (layerId: String, surface: TiledSurface, settings: FerroSettings)? = nil, useAge: Bool = false, paintedLayerCount: Int = 1, view: Bool = false) -> [PaintLayer] {
        let thick = doc.thick
        let ferro = doc.ferro
        let ageCracks = useAge && isAgeActive(age) && age.cracks > 0 && lighting.relief > 0 ? age : nil
        let blastIds = blastChannelLayerIds
        let emitters = (lighting.emissiveCast ?? 0) > 0 ? extractSceneLightEmitters(layers, view: view) : nil
        if view { viewEmittersKey = (emitters?.isEmpty ?? true) ? "" : lightEmittersKey(emitters) }
        let hasLocalLights = (lighting.point != nil && (lighting.point?.intensity ?? 0) > 0) || !(emitters?.isEmpty ?? true)
        if thick == nil && liveThick == nil && ferro == nil && liveFerro == nil && ageCracks == nil && blastIds.isEmpty && !hasLocalLights { return layers }
        let skipFlatBlends: Set<GroupBlendMode> = [
            .mode(.multiply), .mode(.colorBurn), .mode(.linearBurn), .mode(.darken), .mode(.darkerColor),
            .mode(.watercolor), .mode(.shadow), .mode(.screen), .mode(.linearDodge), .mode(.colorDodge),
            .mode(.lighten), .mode(.lighterColor), .mode(.highlight),
        ]
        var ids = thick?.keys ?? []
        for id in blastIds where !ids.contains(id) { ids.append(id) }
        for id in ferro?.keys ?? [] where !ids.contains(id) { ids.append(id) }
        if let live = liveThick, !ids.contains(live.layerId) { ids.append(live.layerId) }
        if let live = liveFerro, !ids.contains(live.layerId) { ids.append(live.layerId) }
        if ageCracks != nil {
            for l in flattenLayers(layers) where l.isPixel && l.visible && !l.pixelSurface.tiles.isEmpty && !ids.contains(l.id) {
                ids.append(l.id)
            }
        }
        if hasLocalLights {
            for l in flattenLayers(layers) where l.isPixel && l.visible && !l.pixelSurface.tiles.isEmpty && !skipFlatBlends.contains(l.blend) && !ids.contains(l.id) {
                ids.append(l.id)
            }
        }
        let magnets = doc.magnets ?? []
        var out = layers
        var env: ReflectionEnv? = nil
        let needsEnv = ids.contains { id in
            guard findLayer(out, id)?.layer.isPixel == true else { return false }
            let ch = liveThick?.layerId == id ? liveThick!.channels : blastViewThick(id, thick?.get(id))
            return !(ch?.reflection?.tiles.isEmpty ?? true)
        }
        var refractionBackdrop: RefractionBackdrop? = nil
        let needsRefraction = ids.contains { id in
            guard findLayer(out, id)?.layer.isPixel == true else { return false }
            let ch = liveThick?.layerId == id ? liveThick!.channels : blastViewThick(id, thick?.get(id))
            return !(ch?.refraction?.tiles.isEmpty ?? true)
        }
        if needsEnv || needsRefraction {
            let scene = sceneUv(roomLight, uvLight)
            let effectivePaper = scene.on ? uvPaper(doc.paper, scene) : doc.paper
            let rgbArr = hexToRgb8(effectivePaper.color)
            let pRgb = (rgbArr[0], rgbArr[1], rgbArr[2])
            var envInputs: [ReflectionLayerInput] = []
            var refrInputs: [RefractionLayerInput] = []
            func collect(_ list: [PaintLayer], _ parentOpacity: Double) {
                for layer in list {
                    if !layer.visible || layer.opacity <= 0 { continue }
                    let op = parentOpacity * layer.opacity
                    if let children = layer.children {
                        collect(children, op)
                    } else if layer.isPixel && !layer.pixelSurface.tiles.isEmpty {
                        let lCh = liveThick?.layerId == layer.id ? liveThick!.channels : blastViewThick(layer.id, thick?.get(layer.id))
                        envInputs.append(ReflectionLayerInput(visible: true, opacity: op, surface: layer.pixelSurface, offset: layer.pixelOffset, reflection: lCh?.reflection))
                        refrInputs.append(RefractionLayerInput(visible: true, opacity: op, surface: layer.pixelSurface, offset: layer.pixelOffset, refraction: lCh?.refraction))
                    }
                }
            }
            collect(out, 1)
            if needsEnv {
                var surfaces: [ObjectIdentifier?] = []
                var keep: [TiledSurface] = []
                var scalars: [Double] = [Double(doc.canvas.width), Double(doc.canvas.height), Double(pRgb.0), Double(pRgb.1), Double(pRgb.2)]
                for e in envInputs {
                    surfaces.append(ObjectIdentifier(e.surface))
                    keep.append(e.surface)
                    surfaces.append(e.reflection.map(ObjectIdentifier.init))
                    if let r = e.reflection { keep.append(r) }
                    scalars.append(e.opacity)
                    scalars.append(Double(e.offset.x))
                    scalars.append(Double(e.offset.y))
                }
                if let cached = reflectionCache, cached.surfaces == surfaces, cached.scalars == scalars {
                    env = cached.env
                } else {
                    let built = buildReflectionEnv(doc.canvas.width, doc.canvas.height, pRgb, envInputs)
                    reflectionCache = (surfaces, scalars, keep, built)
                    env = built
                }
            }
            if needsRefraction {
                var surfaces: [ObjectIdentifier?] = []
                var keep: [TiledSurface] = []
                var scalars: [Double] = [Double(doc.canvas.width), Double(doc.canvas.height), Double(pRgb.0), Double(pRgb.1), Double(pRgb.2)]
                for e in refrInputs {
                    surfaces.append(ObjectIdentifier(e.surface))
                    keep.append(e.surface)
                    scalars.append(e.opacity)
                    scalars.append(Double(e.offset.x))
                    scalars.append(Double(e.offset.y))
                }
                if let cached = refractionCache, cached.surfaces == surfaces, cached.scalars == scalars {
                    refractionBackdrop = cached.backdrop
                } else {
                    let built = buildRefractionBackdrop(doc.canvas.width, doc.canvas.height, pRgb, refrInputs)
                    refractionCache = (surfaces, scalars, keep, built)
                    refractionBackdrop = built
                }
            }
        }
        var gpuEngine: ThickLightingMetalEngine? = nil
        if view && thickLightingGPU {
            if let existing = lightingMetalEngine {
                gpuEngine = existing
            } else {
                let (eng, sup) = ThickLightingMetalEngine.shared()
                lightingMetalEngine = eng
                gpuEngine = eng
                if eng == nil {
                    lightingGpuLastFrame = false
                    lightingGpuFallback = sup.reason ?? "Metal lighting unavailable"
                }
            }
        } else if view && !thickLightingGPU {
            lightingGpuLastFrame = false
            lightingGpuFallback = "thickLightingGPU is off"
        }
        lightingGpuFrameLayers.removeAll()
        for id in ids {
            guard let l = findLayer(out, id)?.layer, l.isPixel else { continue }
            var ch = (liveThick?.layerId == id ? liveThick!.channels : blastViewThick(id, thick?.get(id))) ?? emptyThickChannels()
            if view && liveThick == nil, let animFilm = filmSettleAnimationSurface(id) {
                ch.film = animFilm
            }
            let ferroSurf = liveFerro?.layerId == id ? liveFerro!.surface : ferro?.get(id)
            let ferroSettings = liveFerro?.layerId == id ? liveFerro!.settings : (doc.ferroSettings?.get(id) ?? DEFAULT_FERRO)
            let ferroInput = ferroSurf != nil && !ferroSurf!.tiles.isEmpty
                ? FerroLayerInput(surface: ferroSurf!, magnets: magnets, settings: ferroSettings, offset: l.pixelOffset)
                : nil
            let hasCracks = ageCracks != nil && !l.pixelSurface.tiles.isEmpty
            let hasRefl = !(ch.reflection?.tiles.isEmpty ?? true)
            let hasSculpt = !(ch.sculpt?.tiles.isEmpty ?? true)
            let hasRefr = !(ch.refraction?.tiles.isEmpty ?? true)
            let hasFlatLocal = hasLocalLights && l.visible && !l.pixelSurface.tiles.isEmpty && !skipFlatBlends.contains(l.blend)
            if ch.height.tiles.isEmpty && ch.film.tiles.isEmpty && (ch.flock?.tiles.isEmpty ?? true) && !hasRefl && !hasSculpt && !hasRefr && ferroInput == nil && !hasCracks && !hasFlatLocal { continue }
            let cache = litCaches[id] ?? LitCache()
            litCaches[id] = cache
            let gpuOpt: LitCacheGpuOptions? = gpuEngine.map { eng in
                LitCacheGpuOptions(
                    engine: eng,
                    layerId: lightingGpuOwner + id,
                    onGpu: { [weak self] in
                        guard let self else { return }
                        self.lightingGpuFrameLayers.insert(self.lightingGpuOwner + id)
                        self.lightingGpuLastFrame = true
                        self.lightingGpuFallback = nil
                    },
                    onFallback: { [weak self] reason in
                        self?.lightingGpuLastFrame = false
                        self?.lightingGpuFallback = reason
                    }
                )
            }
            let lit = cache.lit(l.pixelSurface, ch, lighting, viewTilt, ferroInput, ageCracks, paintedLayerCount, l.pixelOffset, hasRefl ? env : nil, hasRefr ? refractionBackdrop : nil, emitters, gpuOpt)
            if lit !== l.pixelSurface { out = mapLayer(out, id) { $0.withSurface(lit) } }
        }
        // Free the textures of layers this frame did not light on the GPU (deleted, emptied or back
        // on the CPU), so removed layers do not keep them for the editor's lifetime (`controller.ts`).
        if let gpuEngine {
            for key in gpuEngine.layerKeys(lightingGpuOwner) where !lightingGpuFrameLayers.contains(key) { gpuEngine.removeLayer(key) }
        }
        return out
    }

    /// Thick-paint channels and lighting as saved (`layerChannels`, `lighting`), and light spills (`lightSpill`).
    func thickJSON() -> JSONObject {
        var out = JSONObject()
        var channels = JSONObject()
        for (id, ch) in doc.thick ?? OrderedMap() where findLayer(doc.layers, id) != nil {
            if let saved = thickToJSON(ch) { channels[id] = saved }
        }
        if !channels.isEmpty { out["layerChannels"] = .object(channels) }
        var spills = JSONObject()
        for (id, s) in lightSpills.sorted(by: { $0.key < $1.key }) where findLayer(doc.layers, id) != nil { spills[id] = s.json }
        if !spills.isEmpty { out["lightSpill"] = .object(spills) }
        if lighting != DEFAULT_LIGHTING { out["lighting"] = lighting.json }
        var fluor = JSONObject()
        for (id, f) in doc.fluor ?? OrderedMap() where findLayer(doc.layers, id) != nil {
            if let saved = fluorToJSON(f) { fluor[id] = saved }
        }
        if !fluor.isEmpty { out["fluor"] = .object(fluor) }
        var thermo = JSONObject()
        for (id, th) in doc.thermo ?? OrderedMap() where findLayer(doc.layers, id) != nil {
            if let saved = thermoToJSON(th) { thermo[id] = saved }
        }
        if !thermo.isEmpty { out["thermo"] = .object(thermo) }
        var chroma = JSONObject()
        for (id, c) in doc.chroma ?? OrderedMap() where findLayer(doc.layers, id) != nil {
            if let saved = chromaToJSON(c) { chroma[id] = saved }
        }
        if !chroma.isEmpty { out["chroma"] = .object(chroma) }
        var phosphor = JSONObject()
        for (id, p) in doc.phosphor ?? OrderedMap() where findLayer(doc.layers, id) != nil {
            if let saved = phosphorToJSON(p) { phosphor[id] = saved }
        }
        if !phosphor.isEmpty { out["phosphor"] = .object(phosphor) }
        var marbling = JSONObject()
        for (id, bath) in doc.marbling ?? OrderedMap() where findLayer(doc.layers, id)?.layer.isPixel == true { marbling[id] = bath.json }
        if !marbling.isEmpty { out["marbling"] = .object(marbling) }
        if let heat = doc.heat, let savedHeat = heatToJSON(heat) { out["heat"] = savedHeat }
        if uvLight != DEFAULT_UV_LIGHT { out["uvLight"] = uvLight.json }
        if roomLight != DEFAULT_ROOM_LIGHT { out["roomLight"] = roomLight.json }
        if glow != DEFAULT_GLOW { out["glow"] = ["charge": .number(JS.round(glow.charge * 1e6) / 1e6)] }
        if let docAge = doc.age { out["age"] = docAge.json }
        return out
    }

    // MARK: - UV blacklight and thermochromic heat

    /// The UV / blacklight view setting.
    public func getUvLight() -> UvLightSettings {
        uvLight
    }

    /// Layers that carry UV-fluorescent ink.
    public func fluorescentLayerIds() -> [String] {
        (doc.fluor ?? OrderedMap()).compactMap { id, s in
            !s.tiles.isEmpty && findLayer(doc.layers, id) != nil ? id : nil
        }
    }

    /// Layers that carry thermochromic ink.
    public func thermochromicLayerIds() -> [String] {
        (doc.thermo ?? OrderedMap()).compactMap { id, s in
            !s.tiles.isEmpty && findLayer(doc.layers, id) != nil ? id : nil
        }
    }

    /// Switches or tunes the virtual UV / blacklight. Saved with the document, not an undo step.
    public func setUvLight(on: Bool? = nil, strength: Double? = nil, ambient: Double? = nil) throws -> UvLightSettings {
        if let s = strength, !(s.isFinite && s >= 0 && s <= 2) {
            throw PaintEditorError("strength \(jsText(s)) is out of range; use 0..2.")
        }
        if let a = ambient, !(a.isFinite && a >= 0 && a <= 1) {
            throw PaintEditorError("ambient \(jsText(a)) is out of range; use 0..1.")
        }
        uvLight = normalizeUvLight(on: on, strength: strength, ambient: ambient, uvLight)
        return uvLight
    }

    /// Reads the document's heat field stats, optional temperature samples at `points`, and `thermochromicLayerIds`.
    public func getHeat(points: [Point2] = []) throws -> JSONObject {
        var samples: [JSONValue] = []
        for (i, p) in points.enumerated() {
            if !p.x.isFinite || !p.y.isFinite {
                throw PaintEditorError("points[\(i)] needs finite x and y in document pixels.")
            }
            let temp = doc.heat.map { JS.round(sampleHeatAt($0, p.x, p.y) * 1000) / 1000 } ?? 0
            samples.append(HeatSample(x: p.x, y: p.y, temperature: temp).json)
        }
        var out = heatStats(doc.heat).json
        out["samples"] = .array(samples)
        out["thermochromicLayerIds"] = .array(thermochromicLayerIds().map { .string($0) })
        return out
    }

    /// Warms (or with `temperature` 0 cools) the canvas heat field along `points`. One undo step.
    public func paintHeat(points: [Point2], radius radiusIn: Double? = nil, temperature tempIn: Double? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before painting heat.") }
        if points.isEmpty { throw PaintEditorError("At least one point is required.") }
        for (i, p) in points.enumerated() where !p.x.isFinite || !p.y.isFinite {
            throw PaintEditorError("Point \(i) has non-finite coordinates.")
        }
        let radius = radiusIn ?? 28
        if !(radius.isFinite && radius >= 1 && radius <= 512) {
            throw PaintEditorError("radius \(jsText(radius)) is out of range; use 1..512 px.")
        }
        let temperature = tempIn ?? 1
        if !(temperature.isFinite && temperature >= 0 && temperature <= 1) {
            throw PaintEditorError("temperature \(jsText(temperature)) is out of range; use 0..1 (0 cools back to ambient).")
        }
        let before = doc
        let field = doc.heat.map(cloneHeatField) ?? createHeatField(doc.canvas.width, doc.canvas.height)
        let painted = paintHeatField(field, points, radius: radius, temperature: temperature)
        let dried = try dryWetFromHeat(field)
        let heated = doc.with { $0.heat = painted.stats.max > 0 ? field : nil }
        let (next, puffed, melted) = heatReactions(heated, field, waxPasses: WAX_PASSES_PER_HEAT)
        if painted.stats.max > 0 || before.heat != nil || wetOp != nil || !puffed.isEmpty || !melted.isEmpty {
            commit(!puffed.isEmpty ? "Puff paint" : !melted.isEmpty ? "Melt wax" : "Paint heat", withWetEvents(next), before: before)
        } else {
            emit()
        }
        var out = painted.stats.json
        out["dried"] = .array(dried)
        out["puffed"] = .array(puffed)
        out["melted"] = .array(melted)
        return out
    }

    /// Advances the heat field by `steps` simulation steps (1..200, default 10). Not an undo step.
    public func advanceHeat(steps stepsIn: Int? = nil) throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before advancing heat.") }
        let steps = stepsIn ?? 10
        if !(steps >= 1 && steps <= 200) {
            throw PaintEditorError("steps \(steps) is out of range; use a whole number 1..200.")
        }
        let sources = surfaceHeatSources(doc.surface)
        if (doc.heat.map { heatStats($0).max == 0 } ?? true) && sources.isEmpty {
            return ["steps": .number(Double(steps)), "max": .number(0), "mean": .number(0), "hotCells": .number(0), "bounds": .null, "dried": .array([]), "puffed": .array([]), "melted": .array([])]
        }
        let field = doc.heat.map(cloneHeatField) ?? createHeatField(doc.canvas.width, doc.canvas.height)
        let stats = advanceHeatField(field, steps: steps, sources: sources)
        let dried = try dryWetFromHeat(field)
        let heated = doc.with { $0.heat = stats.max > 0 ? field : nil }
        // Puff paint the heat reaches puffs, and molten wax flows, as time passes (not an undo step, like drying).
        let (next, puffed, melted) = heatReactions(heated, field, waxPasses: Swift.min(MAX_WAX_PASSES, steps * 2))
        documentRevision += 1
        doc = withWetEvents(next)
        emit()
        var out = stats.json
        out["steps"] = JSONValue.number(Double(steps))
        out["dried"] = JSONValue.array(dried)
        out["puffed"] = JSONValue.array(puffed)
        out["melted"] = JSONValue.array(melted)
        return out
    }

    /// Cools the whole canvas heat field to 0 at once (one undo step when anything was warm).
    public func clearHeat() throws -> JSONObject {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before clearing heat.") }
        guard let heat = doc.heat, heatStats(heat).max > 0 else {
            return ["cleared": .bool(false)]
        }
        commit("Clear heat", doc.with { $0.heat = nil })
        return ["cleared": .bool(true)]
    }

    /**
     * Puffs the puff paint on every unlocked pixel layer where `field` passes its threshold: bakes it
     * into raised matte foam (`bakePuff`). Returns `d` itself when nothing puffed, and one
     * `{ layerId, bounds, pixels }` per layer that puffed.
     */
    func puffFromHeat(_ d: PaintDocumentState, _ field: HeatField) -> (PaintDocumentState, [JSONValue]) {
        guard let thick = d.thick, field.max > 0 else { return (d, []) }
        var next = d
        var puffed: [JSONValue] = []
        for (id, ch) in thick {
            guard let puff = ch.puff, !puff.tiles.isEmpty else { continue }
            guard let layer = findLayer(next.layers, id)?.layer, layer.isPixel, !isLayerLocked(layer.locks, .pixels) else { continue }
            guard let baked = bakePuff(layer.pixelSurface, ch, layer.pixelOffset, field) else { continue }
            let prev = next
            next = prev.with { o in
                o.layers = mapLayer(prev.layers, id) { $0.withSurface(baked.color) }
                var t = prev.thick ?? OrderedMap()
                t.set(id, baked.thick)
                o.thick = t
            }
            puffed.append(["layerId": .string(id), "bounds": baked.bounds.json, "pixels": .number(Double(baked.pixels))])
        }
        return (next, puffed)
    }

    /// Puff paint then encaustic wax: what `field` does to the thick paint of `d` (`puffFromHeat`, then `waxFromHeat`).
    func heatReactions(_ d: PaintDocumentState, _ field: HeatField, waxPasses: Int) -> (PaintDocumentState, [JSONValue], [JSONValue]) {
        let (puffedDoc, puffed) = puffFromHeat(d, field)
        let (next, melted) = waxFromHeat(puffedDoc, field, passes: waxPasses)
        return (next, puffed, melted)
    }

    /**
     * Melts the encaustic wax on every unlocked pixel layer where `field` passes its melt point and
     * lets it flow, and run out of its strokes (downhill on a tilted canvas), for `passes` passes
     * (`meltWax`). Returns `d` itself when nothing melted, and one `{ layerId, bounds, pixels, ran }`
     * per layer whose wax melted.
     */
    func waxFromHeat(_ d: PaintDocumentState, _ field: HeatField, passes: Int) -> (PaintDocumentState, [JSONValue]) {
        guard let thick = d.thick, field.max > 0 else { return (d, []) }
        var next = d
        var melted: [JSONValue] = []
        // Molten wax drips downhill on a tilted canvas.
        let tilt = waxTilt(wet.effectiveTilt)
        for (id, ch) in thick {
            guard let wax = ch.wax, !wax.tiles.isEmpty else { continue }
            guard let layer = findLayer(next.layers, id)?.layer, layer.isPixel, !isLayerLocked(layer.locks, .pixels) else { continue }
            guard let current = next.thick?.get(id), let m = meltWax(layer.pixelSurface, current, layer.pixelOffset, field, passes: Double(passes), tilt: tilt, keepAlpha: isLayerLocked(layer.locks, .transparency)) else { continue }
            let prev = next
            next = prev.with { o in
                o.layers = mapLayer(prev.layers, id) { $0.withSurface(m.color) }
                var t = prev.thick ?? OrderedMap()
                t.set(id, m.thick)
                o.thick = t
            }
            melted.append(["layerId": .string(id), "bounds": m.bounds.json, "pixels": .number(Double(m.pixels)), "ran": .number(Double(m.ran))])
        }
        return (next, melted)
    }

    func dryWetFromHeat(_ field: HeatField) throws -> [JSONValue] {
        let ids = wet.wetLayerIds()
        if ids.isEmpty { return [] }
        guard let hotRect = hotCellsBounds(field, HEAT_DRY_THRESHOLD) else { return [] }
        beginWetOp()
        var dried: [JSONValue] = []
        for id in ids {
            for d in try wet.dry(id, hotRect) where d.bounds != nil {
                dried.append(["layerId": .string(d.layerId), "bounds": rectJSON(d.bounds)])
            }
        }
        if !dried.isEmpty { logWet("dry", data: hotRect.json) }
        return dried
    }

    /// The layers with thermochromic paint shifted toward its hot colour where the canvas is warm.
    func thermoLayers(_ layers: [PaintLayer]) -> [PaintLayer] {
        guard let thermo = doc.thermo, let heat = doc.heat, heat.max > 0 else { return layers }
        var out = layers
        for (id, th) in thermo {
            guard !th.tiles.isEmpty, let l = findLayer(out, id)?.layer, l.isPixel else { continue }
            let cache = thermoCaches[id] ?? ThermoCache()
            thermoCaches[id] = cache
            let shifted = cache.render(l.pixelSurface, th, l.pixelOffset, heat)
            if shifted !== l.pixelSurface { out = mapLayer(out, id) { $0.withSurface(shifted) } }
        }
        return out
    }

    /**
     * The layers with photochromic ink shifted toward its UV colour while the UV light is on, and
     * hydrochromic ink toward its wet colour where the paper is wet (`Chromic.swift`).
     */
    func chromaLayers(_ layers: [PaintLayer]) -> [PaintLayer] {
        guard let chroma = doc.chroma else { return layers }
        let wetLayers: PaintWetLayers = wet
        let light = ChromaLight(uv: chromaUv(uvLight), wetness: { wetLayers.wetnessTile($0, $1) }, wetRevision: wet.clock * 1_000_000 + documentRevision)
        var out = layers
        for (id, ch) in chroma {
            guard !ch.tiles.isEmpty, let l = findLayer(out, id)?.layer, l.isPixel else { continue }
            let cache = chromaCaches[id] ?? ChromaCache()
            chromaCaches[id] = cache
            let shifted = cache.render(l.pixelSurface, ch, l.pixelOffset, light)
            if shifted !== l.pixelSurface { out = mapLayer(out, id) { $0.withSurface(shifted) } }
        }
        return out
    }

    /// Under the UV blacklight: every pixel layer's daylight paint dims to `uvLight.ambient`, any fluorescent ink glows in its own colour, and each fluorescent layer casts a Linear Dodge (`::uv`) spill layer directly above it.
    func uvLayers(_ layers: [PaintLayer]) -> [PaintLayer] {
        let scene = sceneUv(roomLight, uvLight)
        guard scene.on else { return layers }
        let fluor = doc.fluor ?? OrderedMap()
        let phosphor = doc.phosphor ?? OrderedMap()
        let light = doc.light ?? OrderedMap()
        let gain = glowGain(glow.charge, scene.ambient)
        func visit(_ list: [PaintLayer]) -> [PaintLayer] {
            var out: [PaintLayer] = []
            for l in list {
                if let children = l.children {
                    out.append(l.withChildren(visit(children)))
                    continue
                }
                guard l.isPixel else {
                    out.append(l)
                    continue
                }
                let cache = uvCaches[l.id] ?? UvCache()
                uvCaches[l.id] = cache
                let fl = fluor.get(l.id)
                let ph = phosphor.get(l.id)
                let lit = light.get(l.id)
                let surface = cache.render(l.pixelSurface, fl, scene, glow: ph != nil || lit != nil ? UvGlowInput(phosphor: ph, gain: gain, light: lit) : nil)
                out.append(surface !== l.pixelSurface ? l.withSurface(surface) : l)
                if let fl, let spill = cache.spill(fl, scene) {
                    out.append(RasterLayer(id: "\(l.id)::uv", name: "\(l.name) UV", visible: l.visible, opacity: l.opacity, blend: .mode(.linearDodge), content: .pixel(surface: spill, offset: l.pixelOffset, fillOpacity: nil)))
                }
                if let glowSpill = cache.glowSpill(ph, gain) {
                    out.append(RasterLayer(id: "\(l.id)::glow", name: "\(l.name) glow", visible: l.visible, opacity: l.opacity, blend: .mode(.linearDodge), content: .pixel(surface: glowSpill, offset: l.pixelOffset, fillOpacity: nil)))
                }
            }
            return out
        }
        return visit(layers)
    }
}

extension PaintDocumentState {
    /// The document's thick paint without these layers.
    func removingThick(_ ids: [String]) {
        guard var t = thick, ids.contains(where: { t.has($0) }) else { return }
        for id in ids { _ = t.delete(id) }
        thick = t
    }
}

/// The handlers of the wet, thick and light tools.
func paintWetHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    let stillWet = { JSONValue.bool(c.wet.isWet()) }
    h["get_wet_paint"] = { _ in .object(c.wetState()) }
    h["advance_wet_paint"] = { a in
        let x = try AdvanceWetPaintArguments(a)
        return .object(try c.advanceWet(steps: x.steps, seconds: x.seconds))
    }
    h["dry_paint"] = { a in
        let x = try DryPaintArguments(a)
        return .object(try c.dryPaint(layerId: x.layerId, rect: x.rect))
    }
    h["wet_paper"] = { a in
        let x = try WetPaperArguments(a)
        return .object(try c.wetPaper(layerId: x.layerId, rect: x.rect, amount: x.amount))
    }
    h["set_wet_settings"] = { a in
        let layerId = a["layerId"]?.stringValue
        let params = try c.setWetParams(layerId, a.without("layerId"))
        return ["layerId": layerId.map { .string($0) } ?? c.doc.activeLayerId.map { .string($0) } ?? .null, "params": params.json, "stillWet": stillWet()]
    }
    h["set_flow_map"] = { a in
        let layerId = a["layerId"]?.stringValue
        let flow = try c.setFlowMap(layerId, a.without("layerId"))
        return ["layerId": layerId.map { .string($0) } ?? c.doc.activeLayerId.map { .string($0) } ?? .null, "flow": flow.json, "stillWet": stillWet()]
    }
    h["set_canvas_tilt"] = { a in
        let x = try SetCanvasTiltArguments(a)
        return ["tilt": try c.setCanvasTilt(angle: x.angle, direction: x.direction).json, "stillWet": stillWet()]
    }
    h["pause_wet_paint"] = { a in
        let x = try PauseWetPaintArguments(a)
        c.setWetPaused(x.paused)
        if let s = x.speed { try c.setWetSpeed(s) }
        return ["paused": .bool(c.wet.paused), "speed": .number(c.wet.speed), "stillWet": stillWet()]
    }
    h["set_wet_engine"] = { a in
        let x = try SetWetEngineArguments(a)
        return ["engine": try c.setWetEngine(gpu: x.gpu.rawValue, minTiles: x.minTiles).json]
    }
    h["set_water_overlay"] = { a in
        let x = try SetWaterOverlayArguments(a)
        return ["visible": .bool(c.setWaterOverlay(x.visible)), "stillWet": stillWet()]
    }
    h["get_live_patterns"] = { a in
        let x = try GetLivePatternsArguments(a)
        return .object(try c.getLivePatterns(layerId: x.layerId))
    }
    h["set_live_patterns"] = { a in
        _ = try SetLivePatternsArguments(a)
        var out = try c.setLivePatterns(a["layerId"]?.stringValue, a)
        out["stillWet"] = stillWet()
        return .object(out)
    }
    h["seed_live_patterns"] = { a in
        _ = try SeedLivePatternsArguments(a)
        var out = try c.seedLivePatterns(a)
        out["stillWet"] = stillWet()
        return .object(out)
    }
    // Thick paint and light (`thick-tools.ts`).
    h["get_light"] = { a in .object(try c.lightOf(try GetLightArguments(a).layerId)) }
    h["set_light_spill"] = { a in
        let x = try SetLightSpillArguments(a)
        return try c.setLightSpill(x.layerId, radius: x.radius, strength: x.strength).json
    }
    h["clear_light"] = { a in .object(try c.clearLight(try ClearLightArguments(a).layerId)) }
    h["set_lighting"] = { a in
        let x = try SetLightingArguments(a)
        return try c.setLighting(azimuth: x.azimuth, elevation: x.elevation, relief: x.relief, emissiveCast: a["emissiveCast"]?.numberValue).json
    }
    h["set_point_light"] = { a in
        return try c.setPointLight(
            x: a["x"]?.numberValue,
            y: a["y"]?.numberValue,
            z: a["z"]?.numberValue,
            color: a["color"]?.stringValue,
            intensity: a["intensity"]?.numberValue,
            radius: a["radius"]?.numberValue
        ).json
    }
    h["clear_point_light"] = { _ in c.clearPointLight().json }
    h["get_light_emitters"] = { _ in .object(c.getLightEmitters()) }
    h["get_view_tilt"] = { _ in c.getViewTilt().json }
    h["set_view_tilt"] = { a in
        let x = try SetViewTiltArguments(a)
        return try c.setViewTilt(x: x.x, y: x.y).json
    }
    h["get_relief"] = { a in
        let r = try c.reliefOf(try GetReliefArguments(a).layerId)
        return [
            "relief": r.map { info in ["layerId": .string(info.layerId), "bounds": rectJSON(info.bounds), "maxHeight": .number(Double(info.maxHeight))] } ?? .null,
            "lighting": c.lighting.json,
        ]
    }
    h["flatten_relief"] = { a in .object(try c.flattenRelief(try FlattenReliefArguments(a).layerId)) }
    h["set_instant_dry"] = { a in ["instantDry": .bool(c.setInstantDry(a["on"]?.boolValue ?? false))] }
    h["set_uv_light"] = { a in
        let uv = try c.setUvLight(on: a["on"]?.boolValue, strength: a["strength"]?.numberValue, ambient: a["ambient"]?.numberValue)
        return ["on": .bool(uv.on), "strength": .number(uv.strength), "ambient": .number(uv.ambient), "fluorescentLayerIds": .array(c.fluorescentLayerIds().map { .string($0) })]
    }
    h["get_uv_light"] = { _ in
        let uv = c.getUvLight()
        return ["on": .bool(uv.on), "strength": .number(uv.strength), "ambient": .number(uv.ambient), "fluorescentLayerIds": .array(c.fluorescentLayerIds().map { .string($0) })]
    }
    h["paint_heat"] = { a in
        let pts = (a["points"]?.arrayValue ?? []).map { p -> Point2 in
            let o = p.objectValue ?? [:]
            return Point2(x: o["x"]?.numberValue ?? .nan, y: o["y"]?.numberValue ?? .nan)
        }
        return .object(try c.paintHeat(points: pts, radius: a["radius"]?.numberValue, temperature: a["temperature"]?.numberValue))
    }
    h["advance_heat"] = { a in
        let steps: Int? = try a["steps"].map { v in
            guard let n = v.numberValue, n.isFinite, n == JS.floor(n) else {
                throw PaintEditorError("steps \(v.stringified()) is out of range; use a whole number 1..200.")
            }
            return Int(n)
        }
        return .object(try c.advanceHeat(steps: steps))
    }
    h["clear_heat"] = { _ in .object(try c.clearHeat()) }
    h["get_heat"] = { a in
        let pts = (a["points"]?.arrayValue ?? []).map { p -> Point2 in
            let o = p.objectValue ?? [:]
            return Point2(x: o["x"]?.numberValue ?? .nan, y: o["y"]?.numberValue ?? .nan)
        }
        return .object(try c.getHeat(points: pts))
    }
    return h
}
