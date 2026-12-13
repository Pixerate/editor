---
'@pixerate/swift': minor
---

The Swift brush editor can add your own image as a brush tip or grain (#1111): "Add image tip…" and "Add grain image…" in `PaintBrushEditor` pick an image file (or, on iOS, a photo), store it in the brush library as a source and apply it to the active brush. New `addBrushSource` / `brushSourcePNG` read any image ImageIO can decode as PNG, `withBrushSource` matches TypeScript (checked against the new `editor-sources.json` contract), and `PaintEditorModel.addBrushImage` leaves the brush unchanged when an image can't be used, with the reason in `error`.
