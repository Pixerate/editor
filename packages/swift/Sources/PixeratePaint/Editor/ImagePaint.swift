import Foundation
import PixerateCore
import PixerateRaster

/**
 * Image paint (#1092, `image-paint.ts`): brushes paint the pixels of a reference image the host
 * supplies into view, as if the picture lay under the canvas. It is effect paint with the reserved
 * effect id `image.<id>` whose pixels come from the painting (`PaintDocumentState.paintImages`) and
 * not from an effects provider, so strokes, wet and impasto brushes, replays and stroke layers paint
 * it through the effect paint code. An image can be registered as preparing (or failed) before its
 * pixels exist: strokes that paint with it are refused with the reason.
 */

/// Effect ids of image paint start with this; the rest is the image's id.
public let IMAGE_PAINT_PREFIX = "image."
/// The provider id image paint records (image paint needs no effects provider).
public let IMAGE_PAINT_PROVIDER = "image"
/// How the image lies on the canvas, in menu order.
public let IMAGE_PAINT_FITS = ["fill", "fit", "stretch", "none"]

/// An image the painting keeps for image paint.
public struct PaintImage: Equatable, Sendable {
    public var id: String
    public var name: String
    /// The image as a PNG data URL (saved as an asset).
    public var src: String
    public var width: Int
    public var height: Int
}

/// An image the host is still preparing, or that failed (editor state, not saved).
public struct PaintImageState: Equatable, Sendable {
    public var state: String
    public var name: String
    public var progress: Double?
    public var reason: String?
}

/// The image paint strokes use, with its state (`getImagePaint`).
public struct PaintImagePaintInfo: Equatable, Sendable {
    public var image: String
    public var name: String
    public var fit: String
    /// `ready`, `preparing` or `failed`.
    public var state: String
    public var progress: Double?
    public var reason: String?
    /// Why a stroke can't paint with it now, or nil when it can.
    public var blocked: String?

    public var json: JSONObject {
        var o: JSONObject = ["image": .string(image), "name": .string(name), "fit": .string(fit), "state": .string(state)]
        if let progress { o["progress"] = .number(progress) }
        if let reason { o["reason"] = .string(reason) }
        o["blocked"] = blocked.map { .string($0) } ?? .null
        return o
    }
}

/// Whether an effect id is image paint (`image.<id>`).
public func isImagePaintEffectId(_ effect: String) -> Bool { effect.hasPrefix(IMAGE_PAINT_PREFIX) && effect.count > IMAGE_PAINT_PREFIX.count }
/// The image id an `image.<id>` effect paints with.
public func imagePaintImageId(_ effect: String) -> String { String(effect.dropFirst(IMAGE_PAINT_PREFIX.count)) }
/// The effect id that paints with image `id`.
public func imagePaintEffectId(_ id: String) -> String { IMAGE_PAINT_PREFIX + id }

/// Whether `id` is an image id: 1..64 letters, digits, `-` and `_`.
func isImageId(_ id: String) -> Bool {
    !id.isEmpty && id.count <= 64 && id.unicodeScalars.allSatisfy { ($0.isASCII && (CharacterSet.alphanumerics.contains($0))) || $0 == "-" || $0 == "_" }
}

/// Where an image of `w`×`h` lies on a `cw`×`ch` canvas with `fit` (`imagePaintPlacement`).
public func imagePaintPlacement(_ w: Int, _ h: Int, _ cw: Int, _ ch: Int, _ fit: String) -> (x: Int, y: Int, width: Int, height: Int) {
    if fit == "none" { return (0, 0, w, h) }
    if fit == "stretch" { return (0, 0, cw, ch) }
    let kx = Double(cw) / Double(w), ky = Double(ch) / Double(h)
    let k = fit == "fill" ? Swift.max(kx, ky) : Swift.min(kx, ky)
    let width = Swift.max(1, Int(JS.round(Double(w) * k)))
    let height = Swift.max(1, Int(JS.round(Double(h) * k)))
    return (Int(JS.round(Double(cw - width) / 2)), Int(JS.round(Double(ch - height) / 2)), width, height)
}

/// The image laid on a `cw`×`ch` canvas (straight RGBA, clear where the image is not); `scaled` is already at the placement's size (`imagePaintCanvas`).
public func imagePaintCanvas(_ scaled: PixelImage, _ x: Int, _ y: Int, _ cw: Int, _ ch: Int) -> [UInt8] {
    var out = [UInt8](repeating: 0, count: cw * ch * 4)
    let x0 = Swift.max(0, x), y0 = Swift.max(0, y)
    let x1 = Swift.min(cw, x + scaled.width), y1 = Swift.min(ch, y + scaled.height)
    if x1 <= x0 || y1 <= y0 { return out }
    for row in y0..<y1 {
        let from = ((row - y) * scaled.width + (x0 - x)) * 4
        let to = (row * cw + x0) * 4
        let n = (x1 - x0) * 4
        out.replaceSubrange(to..<(to + n), with: scaled.data[from..<(from + n)])
    }
    return out
}

/// FNV-1a of bytes as 8 hex digits (`fnv1aHex`).
public func fnv1aHex<S: Sequence>(_ bytes: S, seed: UInt32 = 0x811c9dc5) -> String where S.Element == UInt8 {
    var h = seed
    for b in bytes {
        h ^= UInt32(b)
        h = h &* 0x01000193
    }
    let hex = String(h, radix: 16)
    return String(repeating: "0", count: Swift.max(0, 8 - hex.count)) + hex
}

/// What the paint well says about image paint (`imagePaintStatus`), or nil when the paint is not an image.
public func imagePaintStatus(_ info: PaintImagePaintInfo?) -> (label: String, ready: Bool, state: String)? {
    guard let info else { return nil }
    let base = "Image paint: \(info.name)"
    if info.state == "preparing" { return ("\(base) — preparing\(info.progress.map { " \(Int(JS.round($0 * 100)))%" } ?? "")", false, "preparing") }
    if info.state == "failed" { return ("\(base) — failed\(info.reason.map { ": \($0)" } ?? "")", false, "failed") }
    return (base, info.blocked == nil, "ready")
}

/// Saved images (`paintImagesToJSON`), or nil without any.
func paintImagesToJSON(_ images: OrderedMap<String, PaintImage>?) -> JSONObject? {
    guard let images, !images.isEmpty else { return nil }
    var out = JSONObject()
    for (id, img) in images { out[id] = .object(["name": .string(img.name), "src": .string(img.src), "width": .number(Double(img.width)), "height": .number(Double(img.height))]) }
    return out
}

/// Saved images read leniently (`readPaintImages`).
func readPaintImages(_ raw: JSONValue) -> (images: OrderedMap<String, PaintImage>, problems: [String]) {
    var images = OrderedMap<String, PaintImage>()
    var problems: [String] = []
    guard let o = raw.objectValue else {
        problems.append("\"paintImages\" is not an object of images; image paint images were dropped.")
        return (images, problems)
    }
    for (id, v) in o {
        let r = v.objectValue
        let w = r?["width"]?.numberValue, h = r?["height"]?.numberValue
        guard isImageId(id), let r, let src = r["src"]?.stringValue, src.hasPrefix("data:"),
              let w, let h, w == w.rounded(), h == h.rounded(), w > 0, h > 0 else {
            problems.append("Image paint image \"\(id)\" could not be read; strokes painted with it keep their pixels but can't be replayed.")
            continue
        }
        let name = r["name"]?.stringValue.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 } ?? id
        images.set(id, PaintImage(id: id, name: name, src: src, width: Int(w), height: Int(h)))
    }
    return (images, problems)
}

extension PaintEditorController {
    /// An image paint's pixels: the painting's image laid on the canvas with the paint's fit (`renderImagePaint`).
    func renderImagePaint(_ p: PaintEffectPaint) throws -> EffectPaintPixels {
        let id = imagePaintImageId(p.effect)
        guard let img = doc.paintImages?.get(id) else { throw PaintEditorError(imageBlocked(id) ?? "The painting has no image \"\(id)\".") }
        let fit = try readImagePaintFit(p.values["fit"])
        let pixels = try decodeImage(img.src, "Image \"\(img.name)\"")
        let w = doc.canvas.width, h = doc.canvas.height
        let place = imagePaintPlacement(pixels.width, pixels.height, w, h, fit)
        let scaled = place.width == pixels.width && place.height == pixels.height ? pixels : resampleImage(pixels, place.width, place.height)
        imagePaintSrcs.set(p.key, img.src)
        if imagePaintSrcs.count > 64, let first = imagePaintSrcs.keys.first { _ = imagePaintSrcs.delete(first) }
        return EffectPaintPixels(width: w, height: h, data: imagePaintCanvas(scaled, place.x, place.y, w, h), map: nil)
    }

    /// The cached render of an image paint, re-rendered when the painting's image changed; nil when it can't be drawn.
    func imagePaintImage(_ p: PaintEffectPaint) -> EffectPaintPixels? {
        guard let src = doc.paintImages?.get(imagePaintImageId(p.effect))?.src else { return nil }
        let key = p.key
        if let img = effectPaintPixels.get(key), img.width == doc.canvas.width, img.height == doc.canvas.height, imagePaintSrcs.get(key) == src {
            _ = effectPaintPixels.delete(key)
            effectPaintPixels.set(key, img)
            return img
        }
        guard let img = try? renderImagePaint(p) else { return nil }
        return cacheEffectPaintImage(p, img)
    }

    func readImagePaintFit(_ raw: JSONValue?) throws -> String {
        guard let raw, raw != .null else { return "fill" }
        guard let s = raw.stringValue, IMAGE_PAINT_FITS.contains(s) else {
            throw PaintEditorError("fit \(raw.stringified()) is not a fit; use fill (cover the canvas, cropping), fit (the whole image inside the canvas), stretch (to the canvas size) or none (its own pixels from the top left).")
        }
        return s
    }

    /// Why a stroke can't paint with image `id` now, or nil when it can (`imageBlocked`).
    func imageBlocked(_ id: String) -> String? {
        if doc.paintImages?.get(id) != nil { return nil }
        if let st = imageStates.get(id) {
            if st.state == "preparing" {
                let pct = st.progress.map { " (\(Int(JS.round($0 * 100)))%)" } ?? ""
                return "The image \"\(st.name)\" is still being prepared\(pct); paint with it once it is ready (list_image_sources shows its state), or choose other paint."
            }
            return "The image \"\(st.name)\" could not be prepared: \(st.reason ?? ""). Supply it again (add_image_source with id \"\(id)\") or choose other paint."
        }
        return "The painting has no image \"\(id)\"; add it with add_image_source (list_image_sources lists the images)."
    }

    private func imageIds() -> [String] {
        var out = (doc.paintImages ?? OrderedMap()).keys
        for k in imageStates.keys where !out.contains(k) { out.append(k) }
        return out
    }

    private func requireImageId(_ id: String, _ what: String = "id") throws -> String {
        if !isImageId(id) { throw PaintEditorError("\(what) \(JSONValue.string(id).stringified()) is not an image id; use 1..64 letters, digits, - or _.") }
        return id
    }

    private func unknownImage(_ id: String) -> PaintEditorError {
        let ids = imageIds()
        return PaintEditorError("There is no image \"\(id)\"; the images are \(ids.isEmpty ? "none" : ids.map { "\"\($0)\"" }.joined(separator: ", ")) (list_image_sources).")
    }

    private func newImageId() -> String {
        let taken = Set(imageIds())
        var n = taken.count + 1
        while taken.contains("img\(n)") { n += 1 }
        return "img\(n)"
    }

    private func imageUses(_ id: String) -> (strokes: Int, paint: Bool) {
        let effect = imagePaintEffectId(id)
        var strokes = doc.strokes.filter { $0.effect?.effect == effect }.count
        for list in (doc.liveStrokes ?? OrderedMap()).values { strokes += list.filter { $0.effect?.effect == effect }.count }
        return (strokes, (effectPaintPending ?? effectPaint)?.effect == effect)
    }

    /// One image paint source and its state, as `list_image_sources` reports it, or nil for an unknown id.
    public func getImageSource(_ id: String) -> JSONObject? {
        let u = imageUses(id)
        var o: JSONObject = ["id": .string(id)]
        if let img = doc.paintImages?.get(id) {
            o["name"] = .string(img.name)
            o["state"] = "ready"
            o["width"] = .number(Double(img.width))
            o["height"] = .number(Double(img.height))
        } else if let st = imageStates.get(id) {
            o["name"] = .string(st.name)
            o["state"] = .string(st.state)
            if let p = st.progress { o["progress"] = .number(p) }
            if let r = st.reason { o["reason"] = .string(r) }
        } else {
            return nil
        }
        o["strokes"] = .number(Double(u.strokes))
        o["paint"] = .bool(u.paint)
        return o
    }

    /// The images brushes can paint with, with their state and uses.
    public func listImageSources() -> [JSONObject] { imageIds().compactMap { getImageSource($0) } }

    /// Adds a reference image for image paint, or supplies one being prepared (`addImageSource`). One undo step.
    @discardableResult
    public func addImageSource(png: String, id idIn: String? = nil, name: String? = nil) throws -> JSONObject {
        let id = try idIn.map { try requireImageId($0) } ?? newImageId()
        if let name, name.trimmingCharacters(in: .whitespaces).isEmpty { throw PaintEditorError("name must be a non-empty string.") }
        let was = doc.paintImages?.get(id)
        if let was {
            let u = imageUses(id).strokes
            if u > 0 { throw PaintEditorError("The image \"\(id)\" (\(was.name)) is already painted with by \(u) stroke\(u == 1 ? "" : "s"), which replay with its pixels; add the new image under another id.") }
        }
        let trimmed = png.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { throw PaintEditorError("The image: pass png (a PNG as base64 or a data URL) or pixels.") }
        let pixels = try decodeImage(trimmed.hasPrefix("data:") ? trimmed : "data:image/png;base64,\(trimmed)", "The image")
        if pixels.width > MAX_IMAGE_SIDE || pixels.height > MAX_IMAGE_SIDE { throw PaintEditorError("The image is \(pixels.width)×\(pixels.height); the limit is \(MAX_IMAGE_SIDE) px per side.") }
        let src = pngDataUrl(pixels.width, pixels.height, pixels.data)
        let pending = imageStates.get(id)
        let given = name?.trimmingCharacters(in: .whitespaces)
        let label = (given?.isEmpty == false ? given : nil) ?? pending?.name ?? was?.name ?? "Image \((doc.paintImages?.count ?? 0) + 1)"
        let image = PaintImage(id: id, name: label, src: src, width: pixels.width, height: pixels.height)
        _ = imageStates.delete(id)
        if let p = effectPaintPending, p.effect == imagePaintEffectId(id) {
            effectPaint = p
            effectPaintPending = nil
        }
        var images = doc.paintImages ?? OrderedMap()
        images.set(id, image)
        commit(was != nil ? "Replace paint image" : "Add paint image", doc.with { $0.paintImages = images })
        return getImageSource(id)!
    }

    /// Registers an image the host is still making, or reports its progress (`prepareImageSource`). Editor state.
    @discardableResult
    public func prepareImageSource(id idIn: String? = nil, name: String? = nil, progress: Double? = nil) throws -> JSONObject {
        let id = try idIn.map { try requireImageId($0) } ?? newImageId()
        if doc.paintImages?.get(id) != nil { throw PaintEditorError("The image \"\(id)\" is ready already; remove it first (remove_image_source) or prepare another id.") }
        if let name, name.trimmingCharacters(in: .whitespaces).isEmpty { throw PaintEditorError("name must be a non-empty string.") }
        if let progress, !(progress >= 0 && progress <= 1) { throw PaintEditorError("progress \(jsText(progress)) is out of range; use 0..1.") }
        let was = imageStates.get(id)
        let label = name?.trimmingCharacters(in: .whitespaces) ?? was?.name ?? "Image \(imageIds().count + (was == nil ? 1 : 0))"
        let p = progress ?? (was?.state == "preparing" ? was?.progress : nil)
        imageStates.set(id, PaintImageState(state: "preparing", name: label, progress: p, reason: nil))
        emit()
        return getImageSource(id)!
    }

    /// Marks a preparing image as failed with `reason` (`failImageSource`). Editor state.
    @discardableResult
    public func failImageSource(_ id: String, reason: String) throws -> JSONObject {
        _ = try requireImageId(id)
        let r = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        if r.isEmpty { throw PaintEditorError("reason must say why the image could not be prepared.") }
        if doc.paintImages?.get(id) != nil { throw PaintEditorError("The image \"\(id)\" is ready; only an image still being prepared can fail.") }
        guard let st = imageStates.get(id) else { throw unknownImage(id) }
        imageStates.set(id, PaintImageState(state: "failed", name: st.name, progress: nil, reason: r))
        emit()
        return getImageSource(id)!
    }

    /// Removes an image no stroke or paint uses (`removeImageSource`).
    @discardableResult
    public func removeImageSource(_ id: String) throws -> (removed: String, name: String) {
        _ = try requireImageId(id)
        let img = doc.paintImages?.get(id)
        let st = imageStates.get(id)
        guard let name = img?.name ?? st?.name else { throw unknownImage(id) }
        let u = imageUses(id)
        if u.strokes > 0 { throw PaintEditorError("The image \"\(id)\" (\(name)) is still painted with by \(u.strokes) stroke\(u.strokes == 1 ? "" : "s"), which replay with its pixels; remove those strokes first (remove_strokes), then remove it.") }
        if u.paint { throw PaintEditorError("The image \"\(id)\" (\(name)) is the paint; choose other paint first (set_color, set_paint or set_image_paint), then remove it.") }
        _ = imageStates.delete(id)
        if img != nil {
            var rest = doc.paintImages!
            _ = rest.delete(id)
            commit("Remove paint image", doc.with { $0.paintImages = rest.isEmpty ? nil : rest })
        } else {
            emit()
        }
        return (id, name)
    }

    /// Paints with a reference image laid on the canvas with `fit` (`setImagePaint`). Editor state.
    @discardableResult
    public func setImagePaint(image: String, fit fitIn: String? = nil) throws -> PaintImagePaintInfo {
        let id = try requireImageId(image, "image")
        let fit = try readImagePaintFit(fitIn.map { .string($0) })
        if doc.paintImages?.get(id) == nil && imageStates.get(id) == nil { throw unknownImage(id) }
        let paint = PaintEffectPaint(effect: imagePaintEffectId(id), provider: IMAGE_PAINT_PROVIDER, values: ["fit": .string(fit)], time: 0)
        paintEpoch += 1
        if doc.paintImages?.get(id) != nil {
            if imagePaintImage(paint) == nil { _ = try renderImagePaint(paint) }
            effectPaint = paint
            effectPaintPending = nil
        } else {
            effectPaint = nil
            effectPaintPending = paint
        }
        gradient = nil
        emit()
        return getImagePaint()!
    }

    /// The image paint strokes use, with its state; nil when the paint is not an image (`getImagePaint`).
    public func getImagePaint() -> PaintImagePaintInfo? {
        guard let p = effectPaintPending ?? effectPaint, isImagePaintEffectId(p.effect) else { return nil }
        let id = imagePaintImageId(p.effect)
        let fitRaw = p.values["fit"]?.stringValue ?? "fill"
        let fit = IMAGE_PAINT_FITS.contains(fitRaw) ? fitRaw : "fill"
        if let img = doc.paintImages?.get(id) { return PaintImagePaintInfo(image: id, name: img.name, fit: fit, state: "ready", blocked: nil) }
        guard let st = imageStates.get(id) else { return PaintImagePaintInfo(image: id, name: id, fit: fit, state: "failed", reason: "The image is no longer in the painting.", blocked: imageBlocked(id)) }
        return PaintImagePaintInfo(image: id, name: st.name, fit: fit, state: st.state, progress: st.progress, reason: st.reason, blocked: imageBlocked(id))
    }

    /// The canvas as a PNG with a content hash of its full-size pixels (`canvasSnapshot`).
    public func canvasSnapshot(belowActive: Bool = false, layerIds idsIn: [String]? = nil, maxSide: Int = 1024, paper: Bool? = nil) throws -> JSONObject {
        if belowActive && idsIn != nil { throw PaintEditorError("Give belowActive or layerIds, not both.") }
        var ids: [String]? = nil
        if belowActive {
            let all = flattenLayers(doc.layers)
            let at = all.firstIndex { $0.id == doc.activeLayerId }
            ids = (at.map { Array(all[..<$0]) } ?? []).filter { $0.type != "group" }.map(\.id)
        } else if let idsIn {
            for id in idsIn where getLayer(id) == nil { throw PaintEditorError("Unknown layer \"\(id)\". Call list_layers for the ids.") }
            ids = idsIn
        }
        if !(maxSide >= 16 && maxSide <= 4096) { throw PaintEditorError("maxSide \(maxSide) is out of range; use 16..4096 px.") }
        let full = compositePixels(paper: paper, layerIds: ids, wet: "dried")
        // Seeded with the size, so canvases with the same bytes in another shape differ.
        let size: [UInt8] = [UInt8(full.width & 0xff), UInt8((full.width >> 8) & 0xff), UInt8(full.height & 0xff), UInt8((full.height >> 8) & 0xff)]
        let hash = fnv1aHex(full.data, seed: UInt32(fnv1aHex(size), radix: 16)!)
        let k = Swift.min(1, Double(maxSide) / Double(Swift.max(full.width, full.height)))
        var w = full.width, h = full.height, data = full.data
        if k < 1 {
            w = Swift.max(1, Int(JS.round(Double(full.width) * k)))
            h = Swift.max(1, Int(JS.round(Double(full.height) * k)))
            data = downsampleRgba(full.data, full.width, full.height, Double(w), Double(h))
        }
        return [
            "png": .string(pngDataUrl(w, h, data)), "width": .number(Double(w)), "height": .number(Double(h)), "hash": .string(hash),
            "layerIds": ids.map { .array($0.map { .string($0) }) } ?? .null,
        ]
    }
}

/// The handlers of the image paint tools (`image-paint-tools.ts`).
func paintImagePaintHandlers(_ c: PaintEditorController) -> [String: PaintToolHandler] {
    var h: [String: PaintToolHandler] = [:]
    h["add_image_source"] = { a in
        let x = try AddImageSourceArguments(a)
        return .object(try c.addImageSource(png: x.png, id: x.id, name: x.name))
    }
    h["prepare_image_source"] = { a in
        let x = try PrepareImageSourceArguments(a)
        return .object(try c.prepareImageSource(id: x.id, name: x.name, progress: x.progress))
    }
    h["fail_image_source"] = { a in
        let x = try FailImageSourceArguments(a)
        return .object(try c.failImageSource(x.id, reason: x.reason))
    }
    h["list_image_sources"] = { _ in .object(["images": .array(c.listImageSources().map { .object($0) })]) }
    h["remove_image_source"] = { a in
        let x = try RemoveImageSourceArguments(a)
        let r = try c.removeImageSource(x.id)
        return .object(["removed": .string(r.removed), "name": .string(r.name)])
    }
    h["set_image_paint"] = { a in
        let x = try SetImagePaintArguments(a)
        return .object(try c.setImagePaint(image: x.image, fit: x.fit?.rawValue).json)
    }
    h["get_image_paint"] = { _ in .object(c.getImagePaint()?.json ?? ["image": .null]) }
    h["get_canvas_snapshot"] = { a in
        let x = try GetCanvasSnapshotArguments(a)
        return .object(try c.canvasSnapshot(belowActive: x.belowActive ?? false, layerIds: x.layerIds, maxSide: x.maxSide ?? 1024, paper: x.paper))
    }
    return h
}
