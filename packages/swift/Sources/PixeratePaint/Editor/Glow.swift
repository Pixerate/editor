import Foundation
import PixerateCore
import PixerateRaster

/**
 * The room light and glow-in-the-dark (phosphorescent) paint (`paint-editor/glow.ts`).
 *
 * - **Room light** (`RoomLightSettings`, `set_room_light`): how much ordinary light is in the room,
 *   1 (lit, the default) .. 0 (dark). Together with the UV light it makes one daylight factor
 *   (`daylightOf`): the room level, times the UV light's `ambient` while the UV light is on. The UV
 *   pass (`UvCache`) dims the paper and every paint that gives no light to it, so in the dark only
 *   light paint, glowing phosphor and (under UV) fluorescent ink show.
 * - **Glow-in-the-dark paint** (`phosphor { color, amount }`): a twin of the stroke lays
 *   `[R, G, B, amount]` into the layer's `doc.phosphor[layerId]`, as fluorescent ink lays `doc.fluor`.
 *   One document charge (`GlowState.charge`, 0..1) says how much light the phosphor holds: it
 *   charges toward the light it sees (room light plus three times the UV strength) and, when that
 *   is less, decays toward it, as time passes (`advance_glow`). Phosphor glows in its own colour at
 *   `charge × (1 - daylight)` (`glowGain`), so it shows in the dark and not in a lit room.
 */

/// The room's ordinary light.
public struct RoomLightSettings: Equatable, Sendable {
    /// How much ordinary light is in the room, 0 (dark) .. 1 (lit, default).
    public var level: Double

    public init(level: Double = 1) {
        self.level = level
    }

    public var json: JSONValue { ["level": .number(level)] }
}

public let DEFAULT_ROOM_LIGHT = RoomLightSettings(level: 1)

/// The room light with `level` (when finite) clamped to 0..1, else `base`'s.
public func normalizeRoomLight(level: Double? = nil, _ base: RoomLightSettings = DEFAULT_ROOM_LIGHT) -> RoomLightSettings {
    guard let v = level, v.isFinite else { return base }
    return RoomLightSettings(level: Swift.min(1, Swift.max(0, v)))
}

/// How much daylight colour shows: the room level, times the UV light's ambient while it is on.
public func daylightOf(_ room: RoomLightSettings, _ uv: UvLightSettings) -> Double {
    room.level * (uv.on ? uv.ambient : 1)
}

/**
 * The settings the UV pass renders with: on while the UV light is on or the room is dimmed, its
 * strength the UV light's (0 while it is off, so fluorescent ink stays dark), its ambient the daylight.
 */
public func sceneUv(_ room: RoomLightSettings, _ uv: UvLightSettings) -> UvLightSettings {
    UvLightSettings(on: uv.on || room.level < 1, strength: uv.on ? uv.strength : 0, ambient: daylightOf(room, uv))
}

/// How much light the phosphor holds.
public struct GlowState: Equatable, Sendable {
    /// Charge, 0 (spent) .. 1 (full, default: paint that has been in the light).
    public var charge: Double

    public init(charge: Double = 1) {
        self.charge = charge
    }
}

public let DEFAULT_GLOW = GlowState(charge: 1)

/// Fraction of the gap to full charge closed per second in full light.
public let GLOW_CHARGE_RATE = 0.5
/// Seconds for the glow's excess over the light it sees to fall to 1/e in the dark.
public let GLOW_DECAY_SECONDS = 60.0

/// The light the phosphor sees, 0..1: the room light plus three times the UV strength.
public func glowExposure(_ room: RoomLightSettings, _ uv: UvLightSettings) -> Double {
    Swift.min(1, room.level + (uv.on ? 3 * uv.strength : 0))
}

/// The charge after `seconds` seeing `exposure` (0..1): charging toward it, or decaying toward it.
public func advanceGlowCharge(_ charge: Double, _ seconds: Double, _ exposure: Double) -> Double {
    if seconds <= 0 { return charge }
    if exposure >= charge { return exposure - (exposure - charge) * JS.exp(-seconds * GLOW_CHARGE_RATE * Swift.max(exposure, 0.05)) }
    return exposure + (charge - exposure) * JS.exp(-seconds / GLOW_DECAY_SECONDS)
}

/// How brightly phosphor glows: its charge where the room's daylight does not wash it out.
public func glowGain(_ charge: Double, _ daylight: Double) -> Double {
    Swift.max(0, charge) * (1 - Swift.min(1, Swift.max(0, daylight)))
}

public func emptyPhosphor() -> TiledSurface { emptySurface(4, 0) }

/**
 * Twin brush that writes or moves the phosphor channel (`doc.phosphor[id]`): with phosphor it lays
 * the glow colour at `amount` where the stroke lays paint; erasers, smudges, blenders and pick-up
 * brushes act on the phosphor already there; other paint covers it (erases it).
 */
func phosphorTwinBrush(_ brush: PaintBrush) -> PaintBrush {
    let amount = brush.phosphor?.amount ?? 0
    var base = brush
    base.phosphor = nil
    base.photochromic = nil
    base.hydrochromic = nil
    base.light = DEFAULT_LIGHT
    base.fluorescence = DEFAULT_FLUORESCENCE
    base.thermochromic = DEFAULT_THERMOCHROMIC
    base.paint = nil
    base.tip.blend = .normal
    if brush.engine == "eraser" || brush.engine == "smudge" || brush.engine == "blender" { return base }
    if brush.engine == "vortex" {
        var v = brushVortex(brush)
        if amount <= 0 { v.ink = 0 }
        var tip = base.tip.json.objectValue!
        tip["opacity"] = .number(amount > 0 ? brush.tip.opacity * amount : brush.tip.opacity)
        return normalizePaintBrush(["tip": .object(tip), "vortex": v.json], base)
    }
    let move = brush.engine == "impasto" ? (brush.impasto.tool == "knife" ? "smudge" : "dab") : brush.engine
    if amount > 0 {
        var behavior = base.behavior.json.objectValue!
        behavior["pickup"] = 0
        var tip = base.tip.json.objectValue!
        tip["opacity"] = .number(brush.tip.opacity * amount)
        return normalizePaintBrush(["engine": .string(move), "behavior": .object(behavior), "tip": .object(tip)], base)
    }
    if brush.engine == "mixer" || brush.behavior.pickup > 0 || (brush.engine == "impasto" && brush.impasto.tool == "knife") {
        return normalizePaintBrush(["engine": .string(move)], base)
    }
    var tip = base.tip.json.objectValue!
    tip["opacity"] = .number(brush.tip.opacity)
    return normalizePaintBrush(["engine": "eraser", "tip": .object(tip)], base)
}

/// The layer's phosphor channel as saved under `ext.phosphor` (`phosphorToJSON`), or nil when empty.
func phosphorToJSON(_ phosphor: TiledSurface?) -> JSONValue? {
    guard let phosphor, let b = phosphor.bounds else { return nil }
    return ["rect": b.json, "phosphor": .string(pngDataUrl(b.width, b.height, readRegion(phosphor, b), 4))]
}

/// Saved form → phosphor channel (`phosphorFromJSON`); throws a sentence when it cannot be read.
func phosphorFromJSON(_ raw: JSONValue) throws -> TiledSurface {
    guard let r = raw.objectValue, jsTruthy(r["rect"]), let url = r["phosphor"]?.stringValue
    else { throw PaintEditorError("not a saved glow-in-the-dark channel") }
    guard let parsed = parseDataUrl(url) else { throw PaintEditorError("the glow-in-the-dark channel is not a PNG data URL") }
    let img = try decodePng(parsed.bytes)
    return try surfaceAtSavedRect(r["rect"], width: img.width, height: img.height, data: img.data, channels: 4)
}

extension PaintDocumentState {
    func settingPhosphor(_ layerId: String, _ next: TiledSurface?) {
        guard let next else { return }
        var out = phosphor ?? OrderedMap()
        if !next.tiles.isEmpty { out.set(layerId, next) } else { _ = out.delete(layerId) }
        phosphor = out
    }

    func removingPhosphor(_ ids: [String]) {
        guard var p = phosphor, ids.contains(where: { p.has($0) }) else { return }
        for id in ids { _ = p.delete(id) }
        phosphor = p
    }
}

/// What `getGlow` reads: the charge, how much daylight shows and how brightly phosphor glows now.
public struct GlowInfo: Equatable, Sendable {
    /// How much light glow-in-the-dark paint holds, 0..1.
    public var charge: Double
    /// How much ordinary colour shows, 0..1 (`daylightOf`).
    public var daylight: Double
    /// How brightly phosphor glows now, 0..1 (`glowGain`).
    public var glowing: Double

    public var json: JSONObject { ["charge": .number(charge), "daylight": .number(daylight), "glowing": .number(glowing)] }
}

extension PaintEditorController {
    /// The room's ordinary light.
    public func getRoomLight() -> RoomLightSettings {
        roomLight
    }

    /// Throws a `PaintEditorError` when a room light level is out of range.
    func checkRoomLight(_ level: Double?) throws {
        if let v = level, !(v.isFinite && v >= 0 && v <= 1) {
            throw PaintEditorError("level \(jsText(v)) is out of range; use 0 (dark) .. 1 (lit).")
        }
    }

    /// Sets the room's ordinary light (0 dark .. 1 lit). Not an undo step; saved with the document.
    @discardableResult
    public func setRoomLight(level: Double?) throws -> RoomLightSettings {
        try checkRoomLight(level)
        roomLight = normalizeRoomLight(level: level, roomLight)
        return roomLight
    }

    /// How much light glow-in-the-dark paint holds (0..1), and how much daylight shows now (0..1).
    public func getGlow() -> GlowInfo {
        let daylight = daylightOf(roomLight, uvLight)
        return GlowInfo(charge: glow.charge, daylight: daylight, glowing: glowGain(glow.charge, daylight))
    }

    /**
     * Lets `seconds` pass for glow-in-the-dark paint: its charge moves toward the light it sees (the
     * room light plus the UV light), charging in light and fading in the dark. Time passing, not an
     * undo step; saved with the document.
     */
    @discardableResult
    public func advanceGlow(seconds: Double = 30) throws -> GlowInfo {
        if !(seconds.isFinite && seconds > 0 && seconds <= 3600) {
            throw PaintEditorError("seconds \(jsText(seconds)) is out of range; use 0..3600 (more than 0).")
        }
        glow = GlowState(charge: advanceGlowCharge(glow.charge, seconds, glowExposure(roomLight, uvLight)))
        return getGlow()
    }

    /// Layers that carry glow-in-the-dark paint.
    public func phosphorLayerIds() -> [String] {
        (doc.phosphor ?? OrderedMap()).compactMap { id, s in
            !s.tiles.isEmpty && findLayer(doc.layers, id) != nil ? id : nil
        }
    }

    /// The room light, glow and glowing layers as `set_room_light` and `get_room_light` return them.
    func roomLightResult() -> JSONValue {
        var out = getGlow().json
        out["level"] = .number(roomLight.level)
        out["phosphorLayerIds"] = .array(phosphorLayerIds().map { .string($0) })
        return .object(out)
    }
}

/// The handlers of the room light and glow tools (`thick-tools.ts`).
func paintGlowHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["set_room_light"] = { a in
        let x = try SetRoomLightArguments(a)
        try c.setRoomLight(level: x.level)
        return c.roomLightResult()
    }
    h["get_room_light"] = { _ in c.roomLightResult() }
    h["advance_glow"] = { a in
        let x = try AdvanceGlowArguments(a)
        let seconds = x.seconds ?? 30
        var out = try c.advanceGlow(seconds: seconds).json
        out["seconds"] = .number(seconds)
        return .object(out)
    }
    return h
}
