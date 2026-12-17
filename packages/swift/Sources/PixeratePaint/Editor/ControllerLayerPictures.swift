import Foundation
import PixerateRaster

/**
 * One layer on its own, kept to draw small for a layers list. Taking it is cheap, so take it where the
 * controller is used; `rgba()` and `png()` composite and scale it, so call them off the main thread.
 *
 * It shows the layer's paint as it looks on the canvas (light, heat, wet paint, masks and effects
 * included) without the paper, and whatever its own opacity, blend and visibility: a hidden or faint
 * layer can still be recognised. Inside a group, the layers keep theirs.
 */
public struct PaintLayerPicture: @unchecked Sendable {
    public let layerId: String
    /// The picture's size in pixels.
    public let width: Int
    public let height: Int
    /// The layer holds no paint, so there is nothing to draw.
    public let isEmpty: Bool
    private let canvas: (width: Int, height: Int)
    private let layer: ViewLayer
    private let sources: BasicRasterSources
    /// The document's own layer (kept, so its identity can't be reused), and the pixels drawn for it.
    private let committed: PaintLayer
    private let surfaces: [Int]

    init(committed: PaintLayer, drawn: PaintLayer, canvas: (width: Int, height: Int), size: (width: Int, height: Int), sources: BasicRasterSources) {
        layerId = committed.id
        width = size.width
        height = size.height
        self.canvas = canvas
        self.committed = committed
        self.sources = sources
        layer = ViewLayer(drawn.copy(visible: true, opacity: 1, blend: .mode(.normal), clipped: false))
        var ids: [Int] = []
        var painted = false
        func walk(_ l: PaintLayer) {
            if let c = l.children { return c.forEach(walk) }
            ids.append(l.pixelSurface.id)
            painted = painted || !l.pixelSurface.tiles.isEmpty
        }
        walk(drawn)
        surfaces = ids
        isEmpty = !painted
    }

    /// Whether `other` draws the same: if so, the picture already made from it still holds.
    public func isSame(as other: PaintLayerPicture) -> Bool {
        committed === other.committed && surfaces == other.surfaces && width == other.width && height == other.height && canvas == other.canvas
    }

    /// `width` × `height` RGBA, not premultiplied.
    public func rgba() -> [UInt8] {
        let full = createPaintCompositor().composite([layer], RasterRect(x: 0, y: 0, width: canvas.width, height: canvas.height), sources)
        if width == canvas.width, height == canvas.height { return full }
        return downsampleRgba(full, canvas.width, canvas.height, Double(width), Double(height))
    }

    public func png() -> [UInt8] { encodePng(width, height, rgba()) }
}

extension PaintEditorController {
    /// A picture of every layer (groups and the layers inside them), keyed by layer id, with its longest
    /// side at most `maxSide` pixels and never larger than the canvas.
    public func layerPictures(maxSide: Double) -> [String: PaintLayerPicture] {
        let w = doc.canvas.width, h = doc.canvas.height
        let s = Swift.min(1, Swift.max(1, maxSide) / Double(Swift.max(1, Swift.max(w, h))))
        let size = s == 1 ? (w, h) : (Swift.max(1, Int((Double(w) * s).rounded())), Swift.max(1, Int((Double(h) * s).rounded())))
        let sources = sources()
        var out: [String: PaintLayerPicture] = [:]
        for node in renderLayers(paper: false, layerIds: listLayers().map(\.id), age: false) {
            guard case .layer(let drawn) = node.kind, let committed = getLayer(drawn.id) else { continue }
            out[drawn.id] = PaintLayerPicture(committed: committed, drawn: drawn, canvas: (w, h), size: size, sources: sources)
        }
        return out
    }
}
