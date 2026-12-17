---
'@pixerate/swift': minor
---

Layer pictures for a layers list: `PaintEditorController.layerPictures(maxSide:)` returns a `PaintLayerPicture` for each layer, showing its paint without the paper. Taking them is cheap; `rgba()` and `png()` do the drawing and can run on any thread. `isSame(as:)` says when a picture already drawn still holds.
