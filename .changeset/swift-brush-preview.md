---
'@pixerate/swift': minor
---

Swift: `PaintBrushEditor` shows a live preview stroke of the brush as edited, redrawn off the main thread after each edit (#1110). New `PaintEditorController.brushThumbnail` (as TypeScript's) and `brushPreviewJob`, which takes the brush, paper, colour and image art so the render can run on another thread.
