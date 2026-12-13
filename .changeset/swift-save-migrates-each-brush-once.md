---
"@pixerate/swift": patch
---

Saving a painting in Swift migrates each distinct brush once instead of once per stroke (`BrushMigrations`). The strokes of one drag or one `paint_strokes` batch share a brush, so a save of a few thousand strokes no longer stalls the main thread for half a second after every change; `recordedStrokeJSON` also no longer migrates a brush it then replaces. The saved JSON is unchanged.
