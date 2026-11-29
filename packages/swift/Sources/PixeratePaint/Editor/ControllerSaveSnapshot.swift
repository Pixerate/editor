import Foundation
import PixerateCore
import PixerateRaster

/**
 * A save taken in two steps, so an app can keep its main thread free: `saveSnapshot` reads the
 * document where it lives (cheap: the JSON tree, the pixels to encode and the layers to composite,
 * all immutable or copied on write), and `document()` / `thumbnailPng()` do the slow work, PNG
 * encoding and compositing, on any thread. `document()` is exactly what `toJSON(strokeLog:)` would
 * have returned when the snapshot was taken, and `thumbnailPng()` what `exportPng(scale:)` would have.
 */
public struct PaintSaveSnapshot: Sendable {
    /// The document with a placeholder for each PNG still to encode.
    let pending: JSONObject
    let encodes: PendingEncodes
    let thumbnail: ThumbnailRender?

    /// PNGs the snapshot put off encoding.
    public var pendingPngCount: Int { encodes.pngs.count }

    /// The saved document, as `toJSON(strokeLog:)` returns it. Encodes every PNG: call it off the main thread.
    public func document() -> JSONObject {
        encodes.resolve(pending)
    }

    /// The thumbnail asked for in `saveSnapshot(thumbnailMaxSide:)` as PNG bytes, as `exportPng(scale:)`
    /// returns them; nil when none was asked for. Composites and encodes: call it off the main thread.
    public func thumbnailPng() -> [UInt8]? {
        guard let t = thumbnail else { return nil }
        let full = createPaintCompositor().composite(t.layers, RasterRect(x: 0, y: 0, width: t.width, height: t.height), t.sources)
        if t.size.width == t.width, t.size.height == t.height { return encodePng(t.width, t.height, full) }
        return encodePng(t.size.width, t.size.height, downsampleRgba(full, t.width, t.height, Double(t.size.width), Double(t.size.height)))
    }
}

/// What `compositePixels()` would composite, kept to composite later: the layers (immutable, with
/// immutable surfaces), the canvas size, and the size to scale the thumbnail to.
struct ThumbnailRender: @unchecked Sendable {
    let layers: [ViewLayer]
    let sources: BasicRasterSources
    let width: Int
    let height: Int
    let size: (width: Int, height: Int)
}

extension PaintEditorController {
    /**
     * A snapshot to save from (`PaintSaveSnapshot`): the document as `toJSON(strokeLog:)` saves it,
     * with its PNGs left to encode later, and optionally the composite for a thumbnail whose longest
     * side is at most `thumbnailMaxSide` pixels (as `exportPng(scale:)`, never upscaled). Take it
     * where the controller is used; encode it anywhere.
     */
    public func saveSnapshot(strokeLog: StrokeLogOption = .all, thumbnailMaxSide: Double? = nil) -> PaintSaveSnapshot {
        let (json, encodes) = PngDeferral.run { toJSON(strokeLog: strokeLog) }
        var thumbnail: ThumbnailRender?
        if let maxSide = thumbnailMaxSide, maxSide > 0 {
            // As `compositePixels()`, but only the cheap part here: the layers to draw.
            let w = doc.canvas.width, h = doc.canvas.height
            let s = Swift.min(1, maxSide / Double(Swift.max(1, Swift.max(w, h))))
            let size = s == 1
                ? (w, h)
                : (Swift.max(1, Int(JS.round(Double(w) * s))), Swift.max(1, Int(JS.round(Double(h) * s))))
            thumbnail = ThumbnailRender(layers: renderLayers(paper: nil, layerIds: nil, wet: "dried", age: nil), sources: sources(), width: w, height: h, size: size)
        }
        return PaintSaveSnapshot(pending: json, encodes: encodes, thumbnail: thumbnail)
    }
}
