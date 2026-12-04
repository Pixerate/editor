import Foundation
import PixerateCore
import PixerateGeometry

// Pattern paints on the controller (the "Patterns (#568)" section of `vector/controller.ts`):
// listing them, filling or stroking shapes with a symbol's pattern, and expanding a pattern fill
// into a clipping group of instances.

/// A pattern fill or stroke in the document (`listPatterns`).
public struct VectorPatternUse: Equatable, Sendable {
    public var nodeId: String
    /// `fill` or `stroke`.
    public var role: String
    /// Index in a paint stack, or nil for the shorthand.
    public var layer: Int?
    /// The pattern, without its resolved art.
    public var pattern: JSONObject
    public var symbolName: String?

    public func toJSON() -> JSONValue {
        .object(JSONObject([
            ("nodeId", .string(nodeId)), ("role", .string(role)), ("layer", layer.map { .number(Double($0)) } ?? .null),
            ("pattern", .object(pattern)), ("symbolName", symbolName.map { .string($0) } ?? .null),
        ]))
    }
}

extension VectorEditorController {
    /// Every pattern fill and stroke in the document: the node, which paint, the pattern and its symbol's name (`listPatterns`).
    public func listPatterns() -> [VectorPatternUse] {
        var names: [String: String] = [:]
        for s in getSymbols() where names[s.id] == nil { names[s.id] = s.name }
        var out: [VectorPatternUse] = []
        walkVectorNodes(doc.nodes) { n, _, _ in
            guard n.isPath else { return }
            func add(_ paint: JSONValue?, _ role: String, _ layer: Int?) {
                guard isVectorPattern(paint), let p = paint?.objectValue else { return }
                let symbolId = p["symbolId"]?.stringValue ?? ""
                out.append(VectorPatternUse(nodeId: n.id, role: role, layer: layer, pattern: stripVectorPatternArt(p), symbolName: names[symbolId]))
            }
            if let fills = n["fills"]?.arrayValue { for (i, l) in fills.enumerated() { add(l["paint"], "fill", i) } } else { add(n.fill, "fill", nil) }
            if let strokes = n["strokes"]?.arrayValue { for (i, l) in strokes.enumerated() { add(l["paint"], "stroke", i) } } else { add(n.stroke, "stroke", nil) }
        }
        return out
    }

    /// Fills (or strokes) the paths in `ids` (default the selection; groups pass it on) with a
    /// pattern of symbol `pattern.symbolId`, as one undo step (`setPattern`). Fails for a missing
    /// symbol, or one that would draw inside itself. Returns the pattern and the paths painted.
    public func setPattern(_ pattern: JSONObject, ids idsIn: [String]? = nil, role: String? = nil, merge: String? = nil) throws -> (result: VectorActionResult, pattern: JSONObject?, ids: [String]?) {
        var raw = pattern
        raw["type"] = "pattern"
        guard let clean = sanitizeVectorPattern(.object(raw)) else { return (.failure("A pattern needs a symbolId (vector.listSymbols lists them)."), nil, nil) }
        let symbolId = clean["symbolId"]?.stringValue ?? ""
        let symbols = getSymbols()
        guard let sym = symbols.first(where: { $0.id == symbolId }) else {
            return (.failure("There is no symbol \"\(symbolId)\"; vector.listSymbols lists them, or make one with vector.makePattern."), nil, nil)
        }
        if let edit = symbolEdit, symbolId == edit.symbolId || vectorSymbolUses(symbols, symbolId, edit.symbolId) {
            return (.failure("\"\(sym.name)\" would draw inside itself: a symbol cannot use itself as a pattern."), nil, nil)
        }
        let ids = idsIn ?? selection
        if ids.isEmpty { return (.failure("Select the shapes to fill with the pattern."), nil, nil) }
        var targets: [String] = []
        for id in ids {
            guard let node = getNode(id) else { return (.failure("There is no node \"\(id)\"."), nil, nil) }
            for p in collectPaintedNodes(node) where p.isPath { targets.append(p.id) }
        }
        if targets.isEmpty { return (.failure("Patterns fill paths; the selection has none (text and empty groups take no pattern)."), nil, nil) }
        let key = role ?? "fill"
        let r = try setStyle(JSONObject([(key, .object(clean))]), ids: targets, label: key == "fill" ? "Pattern Fill" : "Pattern Stroke", merge: merge)
        if !r.ok { return (r, nil, nil) }
        return (.success, clean, targets)
    }

    /// Replaces a path's pattern fill by what it draws, as one undo step (`expandPattern`): a
    /// clipping group of the path's outline and one instance of the symbol per copy, with the
    /// path's strokes kept on top. Returns the new group's id and how many instances it holds.
    public func expandPattern(_ id: String) throws -> (result: VectorActionResult, groupId: String?, instances: Int?) {
        guard let node = getNode(id) else { return (.failure("There is no node \"\(id)\"."), nil, nil) }
        guard node.isPath, isVectorPattern(node.fill), let pattern = node.fill?.objectValue else {
            return (.failure("\"\(id)\" has no pattern fill (vector.listPatterns lists them). Pattern strokes expand after vector.outlineStroke."), nil, nil)
        }
        if hiddenOrLocked(doc.nodes, id) { return (.failure("Unlock and show the object first."), nil, nil) }
        let symbolId = pattern["symbolId"]?.stringValue ?? ""
        guard let bounds = vectorPathLocalBounds(node), truthy(pattern["art"]) else {
            return (.failure("The pattern's symbol \"\(symbolId)\" draws nothing here."), nil, nil)
        }
        let cells = try vectorPatternPlacements(pattern, bounds)
        if cells.count >= VECTOR_PATTERN_MAX_CELLS {
            return (.failure("The pattern would expand to \(VECTOR_PATTERN_MAX_CELLS) or more copies; make it larger (scale) first."), nil, nil)
        }
        let name = getSymbols().first { $0.id == symbolId }?.name ?? "Pattern"
        let transform = node["transform"]
        var clip = node
        clip["transform"] = Optional<JSONValue>.none
        clip.id = newId()
        clip["name"] = "Clip"
        clip["fill"] = "#000000"
        clip["stroke"] = .null
        clip["fills"] = .null
        clip["strokes"] = .null
        let copies: [VectorNode] = cells.map { m in
            VectorNode(props: JSONObject([("id", .string(newId())), ("type", "instance"), ("name", .string(name)), ("symbolId", .string(symbolId)), ("transform", m.json)]))
        }
        let groupId = newId()
        var masked = VectorNode(props: JSONObject([
            ("id", .string(groupId)), ("type", "group"), ("name", .string("\(node.name ?? "Shape") pattern")), ("mask", .object(JSONObject([("type", "clip")]))),
        ]), children: [clip] + copies)
        if let transform { masked["transform"] = transform }
        let hasStroke = vectorStrokes(node).contains { $0["visible"] != .bool(false) }
        var replacement = masked
        if hasStroke {
            var strokeOnly = node
            strokeOnly.id = newId()
            strokeOnly["fill"] = .null
            strokeOnly["fills"] = .null
            replacement = VectorNode(props: JSONObject([("id", .string(newId())), ("type", "group"), ("name", .string(node.name ?? "Shape"))]), children: [masked, strokeOnly])
        }
        try change("Expand Pattern") {
            try replaceNode(id, replacement)
            selection = [replacement.id]
            anchors = []
        }
        return (.success, replacement.id, copies.count)
    }
}
