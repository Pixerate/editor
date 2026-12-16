# [swift] TS Object Identity of Strokes and Document States
- **Issue / Symptom**: Live stroke layers redrew the wrong strokes, and `paintedBounds` merged strokes that were different objects with equal content.
- **Root Cause**: The TS code compares documents and recorded strokes with `!==` (a changed document is a new object; a live layer's strokes are found by identity). Swift structs have no identity, and equal copies compare equal.
- **Solution / Workaround**: `PaintDocumentState` is a class that is never mutated in place (`with { }` makes the copy), so `!==` keeps its meaning. Every `RecordedStroke` carries a `key` from `newStrokeKey()` that copies keep and new strokes don't; code that compares strokes by identity compares keys.
