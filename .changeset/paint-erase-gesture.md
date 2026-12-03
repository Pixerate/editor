---
'@pixerate/editor': minor
---

Live eraser drag across layers (`PaintEditorController.beginErase`, for Pixerate/pixerate#817): each `push` previews the erase at once on every layer the eraser reaches (wet paint while it keeps flowing, dual-colour paint in the colour scheme's replay, stroke, sticker and agent layers) through the usual `takeDirty` / `compositeTiles` loop, without touching the document. `end()` waits for wet paint to settle and records one eraser stroke per layer the eraser took paint from, plus the stickers it touched, as a single undo step (a wet layer it missed keeps flowing), and keeps the preview until a scheme replay catches up; `cancel()` drops it. `activeErase` reports the drag, and `EraserPreviewMask` is exported for hosts that preview their own surfaces. The preview masks layer tiles (immutable) rather than composited buffers, so it never serves a stale tile.
