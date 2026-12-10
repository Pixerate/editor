import Foundation
import PixerateCore

// Raster images in a vector drawing (`vector/image.ts`, `VectorImageNode`): their box, how a
// transform moves them, and reading their fields from untrusted input.

private let IMAGE_ALIGNS: Set<String> = ["xMinYMin", "xMidYMin", "xMaxYMin", "xMinYMid", "xMidYMid", "xMaxYMid", "xMinYMax", "xMidYMax", "xMaxYMax"]

/// `sanitizeVectorImageAspectRatio`: `none`, or an alignment with ` slice` when it slices; nil for the
/// default (`xMidYMid meet`) and for values SVG does not define.
public func sanitizeVectorImageAspectRatio(_ value: JSONValue?) -> String? {
    guard let text = value?.stringValue else { return nil }
    var parts = text.split(whereSeparator: { $0 == " " || $0 == "\t" || $0 == "\n" || $0 == "\r" }).map(String.init)
    if parts.first == "defer" { parts.removeFirst() }
    if parts.isEmpty || parts.count > 2 { return nil }
    let align = parts[0]
    let mode = parts.count > 1 ? parts[1] : "meet"
    if align == "none" { return parts.count == 1 ? "none" : nil }
    if !IMAGE_ALIGNS.contains(align) || (mode != "meet" && mode != "slice") { return nil }
    if align == "xMidYMid" && mode == "meet" { return nil }
    return mode == "slice" ? "\(align) slice" : align
}

/// Whether `value` spells the default `preserveAspectRatio` (`[defer] xMidYMid [meet]`).
private func isDefaultAspectRatio(_ value: JSONValue?) -> Bool {
    guard let text = value?.stringValue else { return false }
    var parts = text.split(whereSeparator: { $0 == " " || $0 == "\t" || $0 == "\n" || $0 == "\r" }).map(String.init)
    if parts.first == "defer" { parts.removeFirst() }
    return parts == ["xMidYMid"] || parts == ["xMidYMid", "meet"]
}

/// `readVectorImageFields`: `href`, `x`, `y`, `width`, `height` and `preserveAspectRatio` checked, in
/// the stored order. Throws with the TS core's messages.
public func readVectorImageFields(_ raw: JSONObject) throws -> JSONObject {
    guard let href = raw["href"]?.stringValue, !href.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
        throw VectorEditorError("href must be a non-empty URL, site path or data: URL.")
    }
    func num(_ name: String, _ fallback: Double? = nil) throws -> Double {
        let v = raw[name] ?? fallback.map { JSONValue.number($0) }
        guard let n = v?.numberValue, n.isFinite else { throw VectorEditorError("\(name) must be a finite number.") }
        if (name == "width" || name == "height") && !(n > 0) { throw VectorEditorError("\(name) must be greater than 0.") }
        return n
    }
    let ratio = sanitizeVectorImageAspectRatio(raw["preserveAspectRatio"])
    if raw["preserveAspectRatio"] != nil && ratio == nil && !isDefaultAspectRatio(raw["preserveAspectRatio"]) {
        throw VectorEditorError("preserveAspectRatio must be \"none\" or an alignment (xMinYMin … xMaxYMax) optionally followed by \"meet\" or \"slice\".")
    }
    var out = JSONObject([("href", .string(href.trimmingCharacters(in: .whitespacesAndNewlines)))])
    out["x"] = .number(try num("x", 0))
    out["y"] = .number(try num("y", 0))
    out["width"] = .number(try num("width"))
    out["height"] = .number(try num("height"))
    if let ratio { out["preserveAspectRatio"] = .string(ratio) }
    return out
}

extension VectorEditorController {
    /// `addImage`: a raster image node over the box at (`x`, `y`). Returns its id.
    @discardableResult
    public func addImage(_ input: JSONObject, _ options: AddVectorNodeOptions = AddVectorNodeOptions()) throws -> String {
        let fields = try readVectorImageFields(input)
        let opacity = input["opacity"]
        if let opacity, !(opacity.numberValue.map { $0 >= 0 && $0 <= 1 } ?? false) { throw VectorEditorError("opacity must be a number from 0 to 1.") }
        var props = JSONObject([("id", .string(newId())), ("type", "image"), ("name", .string(input["name"]?.stringValue ?? "Image"))])
        for (k, v) in fields { props[k] = v }
        if let k = opacity?.numberValue, k < 1 { props["opacity"] = .number(k) }
        var o = options
        if o.label == nil { o.label = "Add Image" }
        return try addNode(VectorNode(props: props), o)
    }
}

extension VectorNode {
    /// `type === 'image'`.
    public var isImage: Bool { typeName == "image" }
}

/// The image's box in its own space (`vectorImageBox`).
public func vectorImageBox(_ node: VectorNode) -> VectorBounds {
    VectorBounds(x: node["x"]?.numberValue ?? 0, y: node["y"]?.numberValue ?? 0, width: node["width"]?.numberValue ?? 0, height: node["height"]?.numberValue ?? 0)
}

/// The image's box as one closed subpath in its own space (`vectorImageRectPath`).
public func vectorImageRectPath(_ node: VectorNode) -> [VectorSubpath] {
    let b = vectorImageBox(node)
    return [VectorSubpath(anchors: [VectorAnchor(x: b.x, y: b.y), VectorAnchor(x: b.x + b.width, y: b.y), VectorAnchor(x: b.x + b.width, y: b.y + b.height), VectorAnchor(x: b.x, y: b.y + b.height)], closed: true)]
}

/// Whole numbers stay whole (rotations leave float noise).
private func tidyImage(_ n: Double) -> Double {
    let r = n.rounded()
    return Swift.abs(n - r) < 1e-9 ? r : n
}

private func tidyMatrix(_ m: VectorMatrix) -> VectorMatrix {
    VectorMatrix(tidyImage(m.a), tidyImage(m.b), tidyImage(m.c), tidyImage(m.d), tidyImage(m.e), tidyImage(m.f))
}

/// `transformVectorImage`: rotation and translation to the rigid `transform`, a positive scale into
/// the box; a mirror or skew keeps the whole matrix.
public func transformVectorImage(_ node: VectorNode, _ m: VectorMatrix) -> VectorNode {
    let total = multiplyMatrices(nodeMatrix(node), m)
    var rest = node
    rest["transform"] = Optional<JSONValue>.none
    let (rigid, residual) = decomposeRigid(total)
    let eps = 1e-9
    if Swift.abs(residual.b) < eps && Swift.abs(residual.c) < eps && residual.a > eps && residual.d > eps {
        let box = vectorImageBox(node)
        rest["x"] = .number(tidyImage(residual.a * box.x + residual.e))
        rest["y"] = .number(tidyImage(residual.d * box.y + residual.f))
        rest["width"] = .number(tidyImage(residual.a * box.width))
        rest["height"] = .number(tidyImage(residual.d * box.height))
        if !isIdentityMatrix(rigid) { rest.transform = tidyMatrix(rigid) }
        return rest
    }
    if !isIdentityMatrix(total) { rest.transform = tidyMatrix(total) }
    return rest
}

/// Whether `p` (in the image's parent space) is in its box or within `tolerance` of it (`vectorImageContains`).
public func vectorImageContains(_ node: VectorNode, _ p: Vec2, _ tolerance: Double = 0, _ parent: VectorMatrix = IDENTITY_MATRIX) -> Bool {
    let m = multiplyMatrices(nodeMatrix(node), parent)
    let q = applyMatrix(invertMatrix(m), p)
    let det = Swift.abs(m.a * m.d - m.b * m.c).squareRoot()
    let t = tolerance / (det == 0 ? 1 : det)
    let b = vectorImageBox(node)
    return q.x >= b.x - t && q.x <= b.x + b.width + t && q.y >= b.y - t && q.y <= b.y + b.height + t
}

/// `vectorImageHrefSummary`: a `data:` URL as its media type and size, anything else whole.
public func vectorImageHrefSummary(_ href: String) -> String {
    guard href.hasPrefix("data:") else { return href }
    let chars = Array(href.utf16)
    guard let comma = chars.firstIndex(of: 44) else { return String(decoding: chars.prefix(40), as: UTF16.self) + "… (0 B)" }
    let head = String(decoding: chars[...comma], as: UTF16.self)
    let body = chars.count - comma - 1
    let bytes = head.contains(";base64,") ? (body * 3) / 4 : body
    let size: String
    if bytes >= 1024 * 1024 { size = String(format: "%.1f MB", Double(bytes) / (1024 * 1024)) }
    else if bytes >= 1024 { size = String(format: "%.1f KB", Double(bytes) / 1024) }
    else { size = "\(bytes) B" }
    return "\(head)… (\(size))"
}
