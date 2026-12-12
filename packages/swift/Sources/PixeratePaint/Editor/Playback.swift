import Foundation
import PixerateCore

// Agent playback for the paint editor's tools (#1120), as `createPaintEditorToolProvider({ director })`
// and `withPaintPlayback` in TS: with a director, the directed tools (strokes, fills and replays)
// are acted out by the agent's cursor, and each call returns once its performance ends. Every other
// tool runs as it does without one.

/// The tools a director acts out (`DIRECTED` in `paint-editor/playback.ts`).
public let paintDirectedTools: Set<String> = ["paint_stroke", "paint_strokes", "stroke_path", "fill_layer", "fill_region", "replay_strokes"]

/**
 * The paint editor provider (`createPaintEditorToolProvider`) with its directed tools played by
 * `director` (`paintDirectedTools`): `paint_stroke` paints its stroke live, `paint_strokes` each
 * stroke in turn and `stroke_path` each subpath (each call one undo step), `fill_layer` and `fill_region` rub and tap
 * first, `replay_strokes` glides to what it copies. The cursor is the calling agent's
 * (`ToolCallContext.actor`), else `actor`. Results and errors are the tools' own.
 */
public func withPaintPlayback(_ provider: AgentToolProvider, director: PaintDirector, actor: PaintPresenceActorInfo = .agent) -> AgentToolProvider {
    provider.mapTools { tool in
        guard paintDirectedTools.contains(tool.name) else { return tool }
        var directed = tool
        let name = tool.name
        directed.handler = { @MainActor args, context in
            let who = context.actor.map { PaintPresenceActorInfo(id: $0.id, name: $0.name) } ?? actor
            return .value(try await directedPaintCall(name, args, director: director, actor: who))
        }
        return directed
    }
}

/// Runs one directed tool call through `director` and returns what the tool returns.
@MainActor
private func directedPaintCall(_ name: String, _ a: JSONObject, director: PaintDirector, actor: PaintPresenceActorInfo) async throws -> JSONValue {
    let c = director.controller
    c.settleSchemeReplay()
    let command: PaintAgentCommand
    switch name {
    case "paint_stroke":
        let x = try PaintStrokeArguments(a)
        let changes = try prepareDirectedBrush(c, brushId: x.brushId, brush: x.brush)
        let points = x.points.compactMap(PenPoint.init(json:))
        var i = PaintStrokeInit(layerId: x.layerId, color: x.color, paint: x.paint, brushId: x.brushId, brush: changes, seed: x.seed)
        i.snapToPerspective = x.snapToPerspective
        try await c.prepareStrokePathEffect(i, points)
        command = .stroke(PaintAgentStroke(i, points: points))
    case "paint_strokes":
        let x = try PaintStrokesArguments(a)
        let changes = try prepareDirectedBrush(c, brushId: x.brushId, brush: x.brush)
        var shared = PaintStrokeInit(layerId: x.layerId, brushId: x.brushId, brush: changes)
        shared.snapToPerspective = x.snapToPerspective
        let items = x.strokes.map(PaintStrokesItem.init(json:))
        for item in items where !item.points.isEmpty { try await c.prepareStrokePathEffect(shared, item.points) }
        // Check every stroke before the director starts painting any of them.
        if items.isEmpty { throw PaintEditorError("strokes is empty; give at least one stroke with points.") }
        for (k, item) in items.enumerated() {
            do { _ = try c.checkPoints(item.points) } catch let e as PaintEditorError { throw PaintEditorError("strokes[\(k)].\(e.message)") }
        }
        let base = x.brushId.flatMap { c.getBrush($0) } ?? c.brush
        command = .strokes(items.map { item in
            var s = shared
            if let color = item.color { s.color = color }
            if let paint = item.paint { s.paint = paint }
            if let seed = item.seed { s.seed = seed }
            return PaintAgentStroke(s, points: item.points)
        }, label: "\(base.name) strokes")
    case "stroke_path":
        let x = try StrokePathArguments(a)
        let changes = try prepareDirectedBrush(c, brushId: x.brushId, brush: x.brush)
        let i = PaintStrokeInit(layerId: x.layerId, color: x.color, paint: x.paint, brushId: x.brushId, brush: changes, seed: x.seed)
        if x.path.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw PaintEditorError("path is empty; give SVG path data in document pixels, e.g. \"M 10 10 C 40 0 80 60 120 30\".")
        }
        let subpaths = try samplePath(x.path, spacing: x.spacing, pressure: x.pressure, speed: x.speed)
        for pts in subpaths { try await c.prepareStrokePathEffect(i, pts) }
        let base = x.brushId.flatMap { c.getBrush($0) } ?? c.brush
        command = .strokes(subpaths.enumerated().map { k, points in
            var s = i
            if let seed = i.seed { s.seed = seed + k }
            s.snapToPerspective = false
            return PaintAgentStroke(s, points: points)
        }, label: "\(base.name) path stroke")
    case "fill_layer":
        command = .fill(a)
    case "fill_region":
        command = .fillRegion(a)
    case "replay_strokes":
        let o = a["origin"]?.objectValue
        let opts = ReplayOptions(
            strokeIds: a["strokeIds"]?.arrayValue?.compactMap(\.stringValue) ?? [], dx: a["dx"]?.numberValue, dy: a["dy"]?.numberValue,
            scale: a["scale"]?.numberValue, rotate: a["rotate"]?.numberValue, flipX: a["flipX"]?.boolValue,
            origin: o.map { ($0["x"]?.numberValue ?? 0, $0["y"]?.numberValue ?? 0) }, pressureScale: a["pressureScale"]?.numberValue,
            layerId: a["layerId"]?.stringValue, color: a["color"]?.stringValue, brushId: a["brushId"]?.stringValue,
            repeatCount: a["repeat"]?.numberValue.map { Int($0) }
        )
        if a["color"] == nil { try await c.prepareReplayEffectPaints(opts) }
        command = .replay(opts)
    default:
        throw PaintEditorError("\(name) is not played by a director.")
    }
    let results = await director.perform(actor, [command])
    guard let r = results.first else { throw PaintEditorError("The director did not run the command.") }
    if let message = r.error { throw PaintEditorError(message) }
    switch r.value {
    case .stroke(let s)?: return strokeResultJSON(s)
    case .strokes(let s)?: return .object(s.json)
    case .object(let o)?: return .object(o)
    case .none?, nil: return .null
    }
}

/// The brush changes of a stroke tool, with the stickers its brush sprays loaded first (as the tools do).
@MainActor
private func prepareDirectedBrush(_ c: PaintEditorController, brushId: String?, brush: JSONValue?) throws -> JSONObject? {
    let changes = try brush.map { try c.brushChanges($0.objectValue ?? [:], from: brushId) }
    if let base = brushId != nil ? c.getBrush(brushId!) : c.brush {
        var merged = changes ?? [:]
        merged["id"] = .string(base.id)
        let refs = brushStickerRefs(normalizePaintBrush(merged, base))
        if !refs.isEmpty { try c.prepareStickers(refs) }
    }
    return changes
}
