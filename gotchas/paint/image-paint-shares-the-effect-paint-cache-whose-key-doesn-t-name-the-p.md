# [core/paint-editor] Image Paint Shares the Effect Paint Cache, Whose Key Doesn't Name the Pixels

- **Issue / Symptom**: After an image paint image was replaced (or an undo took an image back), strokes could keep painting the old picture.
- **Root Cause**: Image paint is effect paint with the id `image.<id>`, so its canvas-sized render is cached by `effectPaintKey`, which holds the effect id and values but not the image's pixels. Replacing or undoing the image changes `doc.paintImages[id].src` behind the same key.
- **Solution / Workaround**: `effectPaintImage` re-renders image paint whenever the `src` its cached render came from (`imagePaintSrcs`) is not the document's current `src`, and image paint is rendered there synchronously, so every path that reads effect paint pixels (strokes, replays, stroke-layer redraws) sees the current picture. A new reader of effect paint pixels must go through `effectPaintImage`, not `effectPaintPixels.get`. Swift's `effectPaintImage` does the same.
