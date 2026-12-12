---
'@pixerate/swift': minor
'@pixerate/editor': patch
---

Swift: agent playback for paint (#1120). `PaintDirector` acts out `stroke`, `strokes`, `fill`, `fill-region`, `replay`, `point` and `say` with an agent's cursor on the main actor, a frame at a time on an injectable clock, painting each stroke through the live-stroke path so the result matches painting at once; a big batch is sped up evenly to `maxPerformanceMs`, and `cancel(_:)` keeps the strokes laid with none left half-open. `PaintPresence` holds each actor's pen position, pen state and note for SwiftUI, `withPaintPlayback` and `PaintEditorModel(director:)` route the directed tools through it, and `PaintCanvasView` draws the cursors (`PaintPresenceOverlay`). New `PaintEditorController.groupLive` paints one undo step over time.

Core: `createPaintConformanceHost` takes `director: true`, which plays the directed tools through a `PaintDirector` on an instant clock (the `director-playback` scenario).
