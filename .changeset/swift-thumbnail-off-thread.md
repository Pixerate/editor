---
"@pixerate/swift": patch
---

`PaintSaveSnapshot.thumbnailPng()` now composites the thumbnail as well as encoding it, so `saveSnapshot(thumbnailMaxSide:)` only collects the layers to draw on the controller's thread. Before, it composited the whole canvas there, which was most of what a save still cost the main thread. The thumbnail is unchanged: still exactly what `exportPng(scale:)` returned when the snapshot was taken.
