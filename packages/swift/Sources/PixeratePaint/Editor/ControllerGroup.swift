import Foundation
import PixerateCore
import PixerateRaster

/// What `previewPaint` painted: where, the layer's pixels there and the picture with them.
public struct PaintPreview {
    public var bounds: RasterRect?
    public var pixels: [UInt8]
    public var composite: [UInt8]
}

/// An undo step being painted over time (`groupLive`).
public final class PaintLiveGroup {
    public let label: String
    var inside = 0

    init(_ label: String) { self.label = label }

    /// Runs `step` as part of the group: painting it starts is not refused as "still being painted".
    public func within<U>(_ step: () throws -> U) rethrows -> U {
        inside += 1
        defer { inside -= 1 }
        return try step()
    }
}

extension PaintEditorController {
    /**
     * Runs `fn` as one undo step named `label`: every change it makes is undone together. Nested
     * groups join the outer one. If `fn` throws, its changes are put back and nothing is recorded.
     */
    public func group<T>(_ label: String, _ fn: () throws -> T) throws -> T {
        if let g = liveGroup, g.inside == 0 { throw PaintEditorError("\"\(g.label)\" is still being painted (one undo step); wait for it to finish before grouping changes.") }
        if grouping != nil { return try fn() }
        let before = doc
        let origin = currentOrigin
        grouping = (label, before, false)
        let result: T
        do {
            result = try fn()
        } catch {
            grouping = nil
            if let op = wetOp {
                wetOp = nil
                pendingWetEvents = []
                try? wet.restore(op.before)
            }
            doc = before
            wet.syncDisplays()
            throw error
        }
        let g = grouping!
        grouping = nil
        if (g.changed && doc !== before) || wetOp != nil {
            let entry = HistoryEntry(label: label, origin: origin, before: before, after: doc)
            if let op = wetOp {
                entry.wet = (op.before, wet.snapshot(), false)
                wetOp = nil
            }
            undoStack.append(entry)
            if undoStack.count > historyLimit { undoStack.removeFirst() }
            redoStack = []
            trimWetHistory()
            notifyCommit(PaintCommitEvent(kind: .execute, label: label, origin: origin))
        }
        // Listeners hear the group once, at its end.
        emit()
        return result
    }

    /// Throws when a live group (`groupLive`) is being painted and the caller is not inside it.
    @inline(never)
    func requireNoLiveGroup(_ what: String) throws {
        if let g = liveGroup, g.inside == 0 {
            throw PaintEditorError("\"\(g.label)\" is still being painted (one undo step); wait for it to finish before \(what).")
        }
    }

    /**
     * Runs `fn` as one undo step named `label` while it paints over time (`group` with an async
     * function, as `group` in `controller.ts` takes a promise): a director's `strokes` paints each
     * stroke live, and they undo together. Unlike `group`, listeners hear every change as it lands,
     * so the canvas shows the strokes as they are painted. Until it ends, painting, undo and other
     * groups are refused unless they run inside `g.within` (the work of `fn` itself). If `fn`
     * throws, its changes are put back and nothing is recorded.
     */
    public func groupLive<T>(_ label: String, _ fn: (PaintLiveGroup) async throws -> T) async throws -> T {
        if liveStroke != nil { throw PaintEditorError("A stroke is in progress; end or cancel it before \"\(label)\".") }
        try requireNoLiveGroup("painting \"\(label)\"")
        if grouping != nil { throw PaintEditorError("Another change is being grouped; \"\(label)\" can't start inside it.") }
        let before = doc
        let origin = currentOrigin
        let g = PaintLiveGroup(label)
        grouping = (label, before, false)
        liveGroup = g
        let result: T
        do {
            result = try await fn(g)
        } catch {
            if liveGroup === g { liveGroup = nil }
            grouping = nil
            liveStroke?.cancel()
            if let op = wetOp {
                wetOp = nil
                pendingWetEvents = []
                try? wet.restore(op.before)
            }
            if doc !== before {
                documentRevision += 1
                doc = before
                wet.syncDisplays()
            }
            emit()
            throw error
        }
        if liveGroup === g { liveGroup = nil }
        let changed = grouping?.changed ?? false
        grouping = nil
        if (changed && doc !== before) || wetOp != nil {
            let entry = HistoryEntry(label: label, origin: origin, before: before, after: doc)
            if let op = wetOp {
                entry.wet = (op.before, wet.snapshot(), false)
                wetOp = nil
            }
            undoStack.append(entry)
            if undoStack.count > historyLimit { undoStack.removeFirst() }
            redoStack = []
            trimWetHistory()
            notifyCommit(PaintCommitEvent(kind: .execute, label: label, origin: origin))
        }
        emit()
        return result
    }

    /**
     * What `fn` would paint, without changing anything: it runs on a new empty layer (above
     * `aboveId`, or at the bottom), and the layer's pixels and the picture with them come back while
     * the document, history and counters stay as they were.
     */
    public func previewPaint(aboveId: String? = nil, bottom: Bool = false, _ fn: (String) throws -> Void) throws -> PaintPreview {
        if previewing { throw PaintEditorError("A preview is already running.") }
        let saved = (doc: doc, undo: undoStack, redo: redoStack, strokeCounter: strokeCounter, seedCounter: seedCounter, mixerLoad: mixerLoad)
        previewing = true
        defer {
            doc = saved.doc
            undoStack = saved.undo
            redoStack = saved.redo
            strokeCounter = saved.strokeCounter
            seedCounter = saved.seedCounter
            mixerLoad = saved.mixerLoad
            previewing = false
        }
        let layer = try addLayer(name: "Preview", aboveId: aboveId)
        if bottom { _ = try moveLayer(layer.id, 0, parentId: .some(nil)) }
        try fn(layer.id)
        guard let found = getLayer(layer.id), found.isPixel, let b = contentBounds(found.pixelSurface) else { return PaintPreview(bounds: nil, pixels: [], composite: []) }
        let x0 = Swift.max(0, b.x), y0 = Swift.max(0, b.y)
        let x1 = Swift.min(doc.canvas.width, b.x + b.width), y1 = Swift.min(doc.canvas.height, b.y + b.height)
        guard x1 > x0, y1 > y0 else { return PaintPreview(bounds: nil, pixels: [], composite: []) }
        let box = RasterRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
        let composite = createPaintCompositor().composite(renderLayers(), box, BasicRasterSources(width: doc.canvas.width, height: doc.canvas.height))
        return PaintPreview(bounds: box, pixels: readRegion(found.pixelSurface, box), composite: composite)
    }
}
