import Foundation
import PixerateCore
import PixerateRaster

// Recolour artwork (#573), ported from `vector/recolor.ts` line by line: list every colour a
// vector document uses, map colours to new ones (exactly, or keeping each colour's tint, lightness
// or hue) and reduce the artwork to a few colours. Keep the two files in step.

/// How `recolor` turns a matched colour into its new one (`VECTOR_RECOLOR_PRESERVE_MODES`).
public let VECTOR_RECOLOR_PRESERVE_MODES = ["exact", "tint", "lightness", "hue"]

/// One colour of the inventory (`VectorColorUse`).
public struct VectorColorUse: Equatable, Sendable {
    /// Lowercase hex (`#rrggbb`, or `#rrggbbaa` when not opaque), or the text as written when it is not hex or rgb().
    public var hex: String
    /// How many colour fields hold it.
    public var uses: Int
    /// The nodes using it, in document order.
    public var nodeIds: [String]
    /// Where it is used (`fill`, `stroke-gradient`, `text`, `background`, ...), in first-seen order.
    public var roles: [String]
    /// The id of the global colour it is, when it is one (`vector.listColors`).
    public var global: String?

    public func toJSON() -> JSONValue {
        var o = JSONObject([
            ("hex", .string(hex)), ("uses", .number(Double(uses))),
            ("nodeIds", .array(nodeIds.map { .string($0) })), ("roles", .array(roles.map { .string($0) })),
        ])
        if let global { o["global"] = .string(global) }
        return .object(o)
    }
}

/// One `{ from, to }` pair of a recolour mapping.
public struct VectorRecolorEntry: Equatable, Sendable {
    public var from: String
    public var to: String
    public init(from: String, to: String) {
        self.from = from
        self.to = to
    }
}

private let SKIP: Set<String> = ["", "none", "transparent", "currentcolor", "inherit"]

/// The key a colour is listed and matched under; nil for no colour (`none`, `transparent`, a `url(...)`).
public func vectorColorKey(_ color: JSONValue?) -> String? {
    guard let s = color?.stringValue else { return nil }
    return vectorColorKey(s)
}

/// The key a colour string is listed and matched under (`vectorColorKey`).
public func vectorColorKey(_ color: String) -> String? {
    let text = color.jsTrimmed.jsLowercased
    if SKIP.contains(text) || text.hasPrefix("url(") || text.hasPrefix("var(") { return nil }
    return normalizeTokenColor(text) ?? text
}

/// A colour visit: the colour and its role, returning the replacement (or the same string).
public typealias VectorColorVisit = (String, String) -> String

private func visitColor(_ color: JSONValue?, _ role: String, _ fn: VectorColorVisit) -> JSONValue? {
    guard let s = color?.stringValue, vectorColorKey(s) != nil else { return color }
    return .string(fn(s, role))
}

/// `patch`: sets the changed keys of `o` (in place, keeping key order).
private func patched(_ o: JSONObject, _ changes: [(String, JSONValue?)]) -> JSONObject {
    var out = o
    for (k, v) in changes {
        guard let v, out[k] != v else { continue }
        out[k] = v
    }
    return out
}

private func mapItems(_ list: [JSONValue], _ fn: (JSONValue) -> JSONValue?) -> JSONValue {
    .array(list.map { fn($0) ?? $0 })
}

/// A paint: a colour string, a gradient (stops), a mesh (colors) or a freeform gradient (points).
private func visitPaint(_ paint: JSONValue?, _ base: String, _ fn: VectorColorVisit) -> JSONValue? {
    if paint?.stringValue != nil { return visitColor(paint, base, fn) }
    guard let o = paint?.objectValue else { return paint }
    if let stops = o["stops"]?.arrayValue {
        let role = "\(base)-gradient"
        return .object(patched(o, [("stops", mapItems(stops) { s in s.objectValue.map { .object(patched($0, [("color", visitColor($0["color"], role, fn))])) } })]))
    }
    if o["type"]?.stringValue == "mesh", let colors = o["colors"]?.arrayValue {
        let role = base == "stroke" ? "stroke-mesh" : "fill-mesh"
        return .object(patched(o, [("colors", mapItems(colors) { visitColor($0, role, fn) })]))
    }
    if o["type"]?.stringValue == "freeform", let points = o["points"]?.arrayValue {
        let role = base == "stroke" ? "stroke-freeform" : "fill-freeform"
        return .object(patched(o, [("points", mapItems(points) { p in p.objectValue.map { .object(patched($0, [("color", visitColor($0["color"], role, fn))])) } })]))
    }
    return paint
}

/// A brushstroke's paint: `{type:'color', color}` or `{type:'gradient', stops}`; the tokens `paint` and `secondary` are not colours.
private func visitBrushPaint(_ paint: JSONValue?, _ fn: VectorColorVisit) -> JSONValue? {
    guard let o = paint?.objectValue else { return paint }
    func brushColor(_ c: JSONValue?) -> JSONValue? {
        if let s = c?.stringValue, s == "paint" || s == "secondary" { return c }
        return visitColor(c, "brush", fn)
    }
    if o["type"]?.stringValue == "color" { return .object(patched(o, [("color", brushColor(o["color"]))])) }
    if o["type"]?.stringValue == "gradient", let stops = o["stops"]?.arrayValue {
        return .object(patched(o, [("stops", mapItems(stops) { s in s.objectValue.map { .object(patched($0, [("color", brushColor($0["color"]))])) } })]))
    }
    return paint
}

private func visitLayers(_ layers: JSONValue?, _ base: String, _ fn: VectorColorVisit) -> JSONValue? {
    guard let list = layers?.arrayValue else { return layers }
    return mapItems(list) { layer in
        guard let o = layer.objectValue else { return layer }
        var changes: [(String, JSONValue?)] = [("paint", visitPaint(o["paint"], base, fn))]
        if let brush = o["brush"]?.objectValue { changes.append(("brush", .object(patched(brush, [("paint", visitBrushPaint(brush["paint"], fn))])))) }
        return .object(patched(o, changes))
    }
}

private let EFFECT_COLOR_KEYS = ["color", "fillColor", "strokeColor"]

private func visitParams(_ list: JSONValue?, _ role: String, _ fn: VectorColorVisit) -> JSONValue? {
    guard let items = list?.arrayValue else { return list }
    return mapItems(items) { item in
        guard let o = item.objectValue, let params = o["params"]?.objectValue else { return item }
        var changes: [(String, JSONValue?)] = []
        for key in EFFECT_COLOR_KEYS where params.contains(key) { changes.append((key, visitColor(params[key], role, fn))) }
        return .object(patched(o, [("params", .object(patched(params, changes)))]))
    }
}

/// Maps every stored colour of one node (not its children) through `fn` (`mapVectorNodeColors`).
public func mapVectorNodeColors(_ node: VectorNode, _ fn: VectorColorVisit) -> VectorNode {
    var n = node
    func set(_ key: String, _ value: JSONValue?) {
        if let value, n[key] != value { n[key] = value }
    }
    // With a paint stack, the shorthand mirrors the stack's top layer: map the stack, then the
    // shorthand through what the stack's colours became, so each colour is visited once.
    for (short, stack) in [("fill", "fills"), ("stroke", "strokes")] {
        if node[stack]?.arrayValue != nil {
            var seen: [String: String] = [:]
            set(stack, visitLayers(node[stack], short) { color, role in
                let next = fn(color, role)
                seen[color] = next
                return next
            })
            if node.has(short) { set(short, visitPaint(node[short], short) { color, _ in seen[color] ?? color }) }
        } else if node.has(short) {
            set(short, visitPaint(node[short], short, fn))
        }
    }
    if let runs = node["runs"]?.arrayValue {
        set("runs", mapItems(runs) { run in
            guard let o = run.objectValue, o.contains("fill") else { return run }
            return .object(patched(o, [("fill", visitPaint(o["fill"], "text", fn))]))
        })
    }
    if let lens = node["lens"]?.objectValue, lens.contains("color") { set("lens", .object(patched(lens, [("color", visitColor(lens["color"], "lens", fn))]))) }
    if let frame = node["frame"]?.objectValue, frame.contains("fill") { set("frame", .object(patched(frame, [("fill", visitPaint(frame["fill"], "frame", fn))]))) }
    if let o = node["overrides"]?.objectValue {
        var changes: [(String, JSONValue?)] = []
        if o.contains("fill") { changes.append(("fill", visitPaint(o["fill"], "fill", fn))) }
        if o.contains("stroke") { changes.append(("stroke", visitPaint(o["stroke"], "stroke", fn))) }
        set("overrides", .object(patched(o, changes)))
    }
    if node.has("effects") { set("effects", visitParams(node["effects"], "effect", fn)) }
    if node.has("filters") { set("filters", visitParams(node["filters"], "filter", fn)) }
    return n
}

/// Depth-first over nodes and group children, skipping generated blend steps.
private func walkColorNodes(_ nodes: [VectorNode], _ fn: (VectorNode) -> Void) {
    for node in nodes {
        if truthy(node["blendStep"]) { continue }
        fn(node)
        if node.isGroup { walkColorNodes(node.children, fn) }
    }
}

/// Every colour used by `nodes` (and their descendants), most used first, then by hex
/// (`collectVectorColors`). `background` adds the document background.
public func collectVectorColors(_ nodes: [VectorNode], background: String? = nil) -> [VectorColorUse] {
    var map: [String: VectorColorUse] = [:]
    var order: [String] = []
    func add(_ color: String, _ role: String, _ id: String?) {
        guard let key = vectorColorKey(color) else { return }
        var entry = map[key] ?? {
            order.append(key)
            return VectorColorUse(hex: key, uses: 0, nodeIds: [], roles: [])
        }()
        entry.uses += 1
        if let id, !entry.nodeIds.contains(id) { entry.nodeIds.append(id) }
        if !entry.roles.contains(role) { entry.roles.append(role) }
        map[key] = entry
    }
    if let background { add(background, "background", nil) }
    walkColorNodes(nodes) { node in
        _ = mapVectorNodeColors(node) { color, role in
            add(color, role, node.id)
            return color
        }
    }
    return order.map { map[$0]! }.sorted { a, b in a.uses != b.uses ? a.uses > b.uses : jsLess(a.hex, b.hex) }
}

/// `a < b` on JavaScript strings (UTF-16 code units).
private func jsLess(_ a: String, _ b: String) -> Bool { Array(a.utf16).lexicographicallyPrecedes(Array(b.utf16)) }

// MARK: - Colour maths (OKLab), matching the TS exactly

struct RecolorLab: Equatable, Sendable {
    var l: Double
    var a: Double
    var b: Double
    var alpha: Double
}

private func srgbToLinear(_ v: Double) -> Double {
    let sign: Double = v > 0 ? 1 : v < 0 ? -1 : v
    let a = Swift.abs(v)
    return sign * (a <= 0.04045 ? a / 12.92 : JS.pow((a + 0.055) / 1.055, 2.4))
}

private func linearToSrgb(_ v: Double) -> Double {
    let sign: Double = v > 0 ? 1 : v < 0 ? -1 : v
    let a = Swift.abs(v)
    return sign * (a <= 0.0031308 ? 12.92 * a : 1.055 * JS.pow(a, 1 / 2.4) - 0.055)
}

private let HEX_DIGITS = Set("0123456789abcdef".utf8)

/// OKLab of a colour key (`#rrggbb` / `#rrggbbaa`); nil for anything else.
func recolorLab(_ key: String) -> RecolorLab? {
    let u = Array(key.utf8)
    guard u.count == 7 || u.count == 9, u[0] == UInt8(ascii: "#"), u.dropFirst().allSatisfy({ HEX_DIGITS.contains($0) }) else { return nil }
    func ch(_ i: Int) -> Double { Double(Int(String(decoding: u[i ..< i + 2], as: UTF8.self), radix: 16)!) / 255 }
    let lr = srgbToLinear(ch(1))
    let lg = srgbToLinear(ch(3))
    let lb = srgbToLinear(ch(5))
    let l = JS.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    let m = JS.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    let s = JS.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    return RecolorLab(
        l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        alpha: u.count == 9 ? ch(7) : 1
    )
}

/// `#rrggbb` (or `#rrggbbaa`) of an OKLab colour, channels clamped to sRGB.
private func recolorHex(_ lab: RecolorLab) -> String {
    let l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b
    let m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b
    let s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b
    let l = l_ * l_ * l_
    let m = m_ * m_ * m_
    let s = s_ * s_ * s_
    let rgb = [
        linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ]
    func byte(_ v: Double) -> Int { Int(JS.round(JS.min(1, JS.max(0, v.isFinite ? v : 0)) * 255)) }
    func hex2(_ n: Int) -> String { (n < 16 ? "0" : "") + String(n, radix: 16) }
    let alpha = byte(lab.alpha)
    return "#" + rgb.map { hex2(byte($0)) }.joined() + (alpha == 255 ? "" : hex2(alpha))
}

private func recolorDistance(_ p: RecolorLab, _ q: RecolorLab) -> Double {
    JS.sqrt(JS.pow(p.l - q.l, 2) + JS.pow(p.a - q.a, 2) + JS.pow(p.b - q.b, 2))
}

/// The colour `color` becomes when `from` maps to `to` under `preserve`.
private func recolorOne(_ color: RecolorLab, _ from: RecolorLab, _ to: RecolorLab, _ preserve: String, _ toHasAlpha: Bool) -> RecolorLab {
    let alpha = toHasAlpha ? to.alpha : color.alpha
    switch preserve {
    case "tint":
        return RecolorLab(l: color.l + to.l - from.l, a: color.a + to.a - from.a, b: color.b + to.b - from.b, alpha: alpha)
    case "lightness":
        return RecolorLab(l: color.l, a: to.a, b: to.b, alpha: alpha)
    case "hue":
        let chroma = JS.sqrt(color.a * color.a + color.b * color.b)
        let toChroma = JS.sqrt(to.a * to.a + to.b * to.b)
        if toChroma < 1e-6 { return RecolorLab(l: color.l, a: 0, b: 0, alpha: alpha) }
        return RecolorLab(l: color.l, a: (to.a / toChroma) * chroma, b: (to.b / toChroma) * chroma, alpha: alpha)
    default:
        return RecolorLab(l: to.l, a: to.a, b: to.b, alpha: alpha)
    }
}

/// A checked recolour mapping (`VectorRecolorPlan`).
public struct VectorRecolorPlan: Sendable {
    struct Entry: Sendable {
        var from: String
        var to: String
        var fromLab: RecolorLab?
        var toLab: RecolorLab
        var toHasAlpha: Bool
    }

    var entries: [Entry]
    public var preserve: String
    public var tolerance: Double
    /// The `from` keys, in order.
    public var froms: [String] { entries.map(\.from) }
}

/// Checks a mapping (`planVectorRecolor`): returns the plan, or throws the sentence that explains what is wrong.
public func planVectorRecolor(_ map: [VectorRecolorEntry], preserve: String? = nil, tolerance: Double? = nil) throws -> VectorRecolorPlan {
    let preserve = preserve ?? "exact"
    if !VECTOR_RECOLOR_PRESERVE_MODES.contains(preserve) { throw VectorEditorError("preserve must be one of \(VECTOR_RECOLOR_PRESERVE_MODES.joined(separator: ", ")); got \"\(preserve)\".") }
    let tol = tolerance ?? 0
    if !(tol >= 0 && tol <= 1) { throw VectorEditorError("tolerance must be between 0 and 1 (an OKLab distance; 0.1 catches near shades); got \(JSONValue.jsString(tol)).") }
    if map.isEmpty { throw VectorEditorError("Pass at least one { from, to } pair; vector.listColors lists the colours in use.") }
    var seen = Set<String>()
    var entries: [VectorRecolorPlan.Entry] = []
    for (i, entry) in map.enumerated() {
        guard let from = vectorColorKey(entry.from) else { throw VectorEditorError("map[\(i)].from \"\(entry.from)\" is not a colour.") }
        guard let to = normalizeTokenColor(entry.to), let toLab = recolorLab(to) else {
            throw VectorEditorError("map[\(i)].to \"\(entry.to)\" is not a colour; use hex such as \"#1f4e79\" or rgb().")
        }
        if seen.contains(from) { throw VectorEditorError("map has \"\(from)\" twice; give each colour one target.") }
        seen.insert(from)
        let fromLab = recolorLab(from)
        if preserve != "exact" && fromLab == nil { throw VectorEditorError("map[\(i)].from \"\(entry.from)\" must be a hex or rgb() colour for preserve \"\(preserve)\".") }
        entries.append(.init(from: from, to: to, fromLab: fromLab, toLab: toLab, toHasAlpha: to.utf8.count == 9))
    }
    return VectorRecolorPlan(entries: entries, preserve: preserve, tolerance: tol)
}

/// The new colour for `color` under `plan`, or nil when no entry matches it (`recolorVectorColor`).
public func recolorVectorColor(_ color: String, _ plan: VectorRecolorPlan) -> String? {
    guard let key = vectorColorKey(color) else { return nil }
    var best: VectorRecolorPlan.Entry?
    let lab = recolorLab(key)
    // An opaque `from` also matches its translucent versions (`#ff000080` under `#ff0000`), keeping their alpha.
    let exact = plan.entries.first { $0.from == key } ?? (key.utf8.count == 9 ? plan.entries.first { $0.from == String(key.prefix(7)) } : nil)
    if let exact { best = exact }
    else if plan.tolerance > 0, let lab {
        var bestDistance = Double.infinity
        for e in plan.entries {
            guard let fromLab = e.fromLab else { continue }
            let d = recolorDistance(lab, fromLab)
            if d <= plan.tolerance && d < bestDistance {
                best = e
                bestDistance = d
            }
        }
    }
    guard let best else { return nil }
    guard let lab, let fromLab = best.fromLab else { return best.to }
    return recolorHex(recolorOne(lab, fromLab, best.toLab, plan.preserve, best.toHasAlpha))
}

/// Groups an inventory into at most `count` clusters by merging the two closest (OKLab distance
/// between their most-used colours) and maps each colour to its cluster's most-used colour
/// (`reduceVectorColors`). Colours that are not hex or rgb() are left out.
public func reduceVectorColors(_ colors: [VectorColorUse], _ count: Int) -> [VectorRecolorEntry] {
    struct Cluster {
        var rep: VectorColorUse
        var lab: RecolorLab
        var members: [VectorColorUse]
    }
    var clusters: [Cluster] = colors.compactMap { c in recolorLab(c.hex).map { Cluster(rep: c, lab: $0, members: [c]) } }
    while clusters.count > count {
        var bi = 0, bj = 1
        var bd = Double.infinity
        for i in 0 ..< clusters.count {
            for j in (i + 1) ..< clusters.count {
                let d = recolorDistance(clusters[i].lab, clusters[j].lab)
                if d < bd {
                    bd = d
                    bi = i
                    bj = j
                }
            }
        }
        let a = clusters[bi]
        let b = clusters[bj]
        // `colors` is most-used first, so the earlier cluster's representative wins ties.
        let keep = b.rep.uses > a.rep.uses ? b : a
        let merged = Cluster(rep: keep.rep, lab: keep.lab, members: a.members + b.members)
        clusters.remove(at: bj)
        clusters[bi] = merged
    }
    var out: [VectorRecolorEntry] = []
    for cluster in clusters {
        for m in cluster.members where m.hex != cluster.rep.hex { out.append(VectorRecolorEntry(from: m.hex, to: cluster.rep.hex)) }
    }
    return out
}

// MARK: - Controller

/// What `recolor` and `reduceColors` return: the nodes changed and each colour replacement.
public struct VectorRecolorReport: Equatable, Sendable {
    public struct Replacement: Equatable, Sendable {
        public var from: String
        public var to: String
        public var uses: Int
    }

    public var changed: [String]
    public var replaced: [Replacement]
    public var locked: [String]
    /// How many colours remain (`reduceColors` only).
    public var colors: Int?

    public func toJSON() -> JSONValue {
        var o = JSONObject([
            ("changed", .array(changed.map { .string($0) })),
            ("replaced", .array(replaced.map { .object(JSONObject([("from", .string($0.from)), ("to", .string($0.to)), ("uses", .number(Double($0.uses)))])) })),
            ("locked", .array(locked.map { .string($0) })),
        ])
        if let colors { o["colors"] = .number(Double(colors)) }
        return .object(o)
    }
}

public extension VectorEditorController {
    /// The roots of a colour operation: `ids` in document order (leaving out any inside another
    /// listed), or the whole document.
    private func colorScope(_ ids: [String]?) throws -> [VectorNode] {
        guard let ids else { return doc.nodes }
        for id in ids where getNode(id) == nil { throw VectorEditorError("There is no node \"\(id)\".") }
        let wanted = Set(ids)
        var nodes: [VectorNode] = []
        func go(_ list: [VectorNode]) {
            for n in list {
                if wanted.contains(n.id) { nodes.append(n) }
                else if n.isGroup { go(n.children) }
            }
        }
        go(doc.nodes)
        return nodes
    }

    /// Every colour the artwork uses (the background too when `ids` is nil), most used first (`listColors`).
    func listColors(ids: [String]? = nil) throws -> [VectorColorUse] {
        let nodes = try colorScope(ids)
        var colors = collectVectorColors(nodes, background: ids == nil ? doc.background : nil)
        let globals = globalColors
        if !globals.isEmpty {
            for i in colors.indices { if let g = globals.first(where: { $0.color == colors[i].hex }) { colors[i].global = g.id } }
        }
        return colors
    }

    /// Replaces colours as one undo step (`recolor`); throws, changing nothing, when no colour matches.
    @discardableResult
    func recolor(_ map: [VectorRecolorEntry], preserve: String? = nil, tolerance: Double? = nil, ids: [String]? = nil, label: String? = nil, includeLocked: Bool = false,
                 globalColors setGlobals: [VectorGlobalColor]? = nil) throws -> VectorRecolorReport {
        let plan = try planVectorRecolor(map, preserve: preserve, tolerance: tolerance)
        let roots = Set(try colorScope(ids).map(\.id))
        var replaced: [VectorRecolorReport.Replacement] = []
        var index: [String: Int] = [:]
        var unchanged = 0
        var touched = false
        func swap(_ color: String) -> String {
            guard let next = recolorVectorColor(color, plan) else { return color }
            let from = vectorColorKey(color) ?? color
            if next == from {
                unchanged += 1
                return color
            }
            let key = "\(from)\u{0}\(next)"
            if let i = index[key] { replaced[i].uses += 1 }
            else {
                index[key] = replaced.count
                replaced.append(.init(from: from, to: next, uses: 1))
            }
            touched = true
            return next
        }
        var changed: [String] = []
        var locked: [String] = []
        func walk(_ list: [VectorNode], _ inScope: Bool, _ inLocked: Bool) -> [VectorNode] {
            list.map { node in
                if truthy(node["blendStep"]) { return node }
                let scoped = inScope || roots.contains(node.id)
                let isLocked = !includeLocked && (inLocked || node.isLocked)
                var next = node
                if scoped && isLocked {
                    var hits = 0
                    _ = mapVectorNodeColors(node) { c, _ in
                        if let to = recolorVectorColor(c, plan), to != vectorColorKey(c) { hits += 1 }
                        return c
                    }
                    if hits > 0 { locked.append(node.id) }
                } else if scoped {
                    touched = false
                    next = mapVectorNodeColors(node) { c, _ in swap(c) }
                    if touched { changed.append(node.id) }
                }
                if next.isGroup {
                    let children = walk(next.children, scoped, isLocked)
                    if children != next.children { next.children = children }
                }
                return next
            }
        }
        let nodes = walk(doc.nodes, ids == nil, false)
        var background = doc.background
        if ids == nil, let bg = background {
            let next = swap(bg)
            if next != bg { background = next }
        }
        if replaced.isEmpty {
            if unchanged > 0 && locked.isEmpty { throw VectorEditorError("Every matching colour is already its target colour; nothing changed.") }
            if !locked.isEmpty { throw VectorEditorError("The matching colours are all on locked nodes (\(locked.joined(separator: ", "))); unlock them first.") }
            let within = plan.tolerance != 0 ? " within \(JSONValue.jsString(plan.tolerance))" : ""
            throw VectorEditorError("No colour in \(ids != nil ? "those nodes" : "the artwork") matches \(plan.froms.joined(separator: ", "))\(within); vector.listColors lists the colours in use.")
        }
        // A whole-document recolour carries the global colours it changes along, so they stay linked.
        let current = globalColors
        var globals = setGlobals ?? current
        if setGlobals == nil && ids == nil && !globals.isEmpty {
            let before = globals
            globals = before.map { g in
                guard let to = recolorVectorColor(g.color, plan), to != g.color, !before.contains(where: { $0.id != g.id && $0.color == to }) else { return g }
                var next = g
                next.color = to
                return next
            }
        }
        change(label ?? "Recolor") {
            setDoc(nodes)
            if background != doc.background { doc.background = background }
            if globals != current { doc["globalColors"] = .array(globals.map { $0.toJSON() }) }
        }
        return VectorRecolorReport(changed: changed, replaced: replaced, locked: locked, colors: nil)
    }

    /// Reduces the artwork (or `ids`) to at most `count` colours as one undo step (`reduceColors`).
    @discardableResult
    func reduceColors(_ count: Double, ids: [String]? = nil, label: String? = nil) throws -> VectorRecolorReport {
        if !(count.isFinite && count.rounded(.towardZero) == count) || count < 1 {
            throw VectorEditorError("count must be a whole number of colours, at least 1; got \(JSONValue.jsString(count)).")
        }
        let listed = try listColors(ids: ids)
        let mapping = reduceVectorColors(listed, Int(count))
        if mapping.isEmpty {
            let n = listed.count
            throw VectorEditorError("The artwork already uses \(n) colour\(n == 1 ? "" : "s"), no more than \(JSONValue.jsString(count)).")
        }
        var report = try recolor(mapping, ids: ids, label: label ?? "Reduce Colors")
        report.colors = try listColors(ids: ids).count
        return report
    }
}

// MARK: - Global colours

/// A named document colour (`VectorGlobalColor`).
public struct VectorGlobalColor: Equatable, Sendable {
    public var id: String
    public var name: String
    public var color: String

    public init(id: String, name: String, color: String) {
        self.id = id
        self.name = name
        self.color = color
    }

    public func toJSON() -> JSONValue { .object(JSONObject([("id", .string(id)), ("name", .string(name)), ("color", .string(color))])) }
}

/// A global colour with its uses (`vector.listGlobalColors`).
public struct VectorGlobalColorUse: Equatable, Sendable {
    public var color: VectorGlobalColor
    public var uses: Int
    public var nodeIds: [String]

    public func toJSON() -> JSONValue {
        var o = color.toJSON().objectValue!
        o["uses"] = .number(Double(uses))
        o["nodeIds"] = .array(nodeIds.map { .string($0) })
        return .object(o)
    }
}

public extension VectorEditorController {
    /// The document's global colours (`doc.globalColors`).
    var globalColors: [VectorGlobalColor] {
        (doc["globalColors"]?.arrayValue ?? []).compactMap { v in
            guard let o = v.objectValue, let id = o["id"]?.stringValue, let name = o["name"]?.stringValue, let color = o["color"]?.stringValue else { return nil }
            return VectorGlobalColor(id: id, name: name, color: color)
        }
    }

    /// The global colours with their uses (`listGlobalColors`).
    func listGlobalColors() -> [VectorGlobalColorUse] {
        let colors = (try? listColors()) ?? []
        return globalColors.map { g in
            let use = colors.first { $0.hex == g.color }
            return VectorGlobalColorUse(color: g, uses: use?.uses ?? 0, nodeIds: use?.nodeIds ?? [])
        }
    }

    /// Adds a global colour (`addGlobalColor`): one undo step; returns it with its uses.
    @discardableResult
    func addGlobalColor(name: String, color: String) throws -> (color: VectorGlobalColor, uses: Int) {
        let label = name.jsTrimmed
        if label.isEmpty { throw VectorEditorError("name must not be empty.") }
        guard let hex = normalizeTokenColor(color) else { throw VectorEditorError("\"\(color)\" is not a colour; use hex such as \"#1f4e79\" or rgb().") }
        let globals = globalColors
        if let taken = globals.first(where: { $0.name == label }) {
            throw VectorEditorError("There is already a global colour named \"\(label)\" (\(taken.id)); pick another name or change it with vector.setGlobalColor.")
        }
        if let same = globals.first(where: { $0.color == hex }) { throw VectorEditorError("\(hex) is already the global colour \"\(same.name)\" (\(same.id)).") }
        var n = 1
        while globals.contains(where: { $0.id == "gc\(n)" }) { n += 1 }
        let entry = VectorGlobalColor(id: "gc\(n)", name: label, color: hex)
        change("Add Global Color") { doc["globalColors"] = .array((globals + [entry]).map { $0.toJSON() }) }
        return (entry, listGlobalColors().first { $0.color.id == entry.id }?.uses ?? 0)
    }

    /// Changes a global colour's colour and / or name as one undo step (`setGlobalColor`).
    @discardableResult
    func setGlobalColor(_ id: String, color newColor: String? = nil, name newName: String? = nil) throws -> (color: VectorGlobalColor, changed: [String], uses: Int) {
        let globals = globalColors
        guard let g = globals.first(where: { $0.id == id }) else { throw VectorEditorError("There is no global colour \"\(id)\"; vector.listGlobalColors lists them.") }
        if newColor == nil && newName == nil { throw VectorEditorError("Pass color and / or name.") }
        var name = g.name
        if let newName {
            name = newName.jsTrimmed
            if name.isEmpty { throw VectorEditorError("name must not be empty.") }
            if let taken = globals.first(where: { $0.id != g.id && $0.name == name }) { throw VectorEditorError("There is already a global colour named \"\(name)\" (\(taken.id)).") }
        }
        var color = g.color
        if let newColor {
            guard let hex = normalizeTokenColor(newColor) else { throw VectorEditorError("\"\(newColor)\" is not a colour; use hex such as \"#1f4e79\" or rgb().") }
            if let other = globals.first(where: { $0.id != g.id && $0.color == hex }) {
                throw VectorEditorError("\(hex) is the global colour \"\(other.name)\" (\(other.id)); the two would merge. Pick another colour or remove one with vector.removeGlobalColor.")
            }
            color = hex
        }
        let updated = VectorGlobalColor(id: id, name: name, color: color)
        let next = globals.map { $0.id == id ? updated : $0 }
        var changed: [String] = []
        var done = false
        if color != g.color, let report = try? recolor([VectorRecolorEntry(from: g.color, to: color)], label: "Edit Global Color", includeLocked: true, globalColors: next) {
            changed = report.changed
            done = true
        }
        if !done {
            // Only the name changed, or nothing uses the colour yet.
            change("Edit Global Color") { doc["globalColors"] = .array(next.map { $0.toJSON() }) }
        }
        return (updated, changed, listGlobalColors().first { $0.color.id == id }?.uses ?? 0)
    }

    /// Removes a global colour (`removeGlobalColor`); its uses keep their colour.
    func removeGlobalColor(_ id: String) throws {
        let globals = globalColors
        guard globals.contains(where: { $0.id == id }) else { throw VectorEditorError("There is no global colour \"\(id)\"; vector.listGlobalColors lists them.") }
        let rest = globals.filter { $0.id != id }
        change("Remove Global Color") { doc["globalColors"] = rest.isEmpty ? nil : .array(rest.map { $0.toJSON() }) }
    }
}
