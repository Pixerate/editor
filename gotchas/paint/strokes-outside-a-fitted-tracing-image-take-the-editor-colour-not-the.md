# [core|swift/paint] Strokes Outside a Fitted Tracing Image Take the Editor Colour, Not the Picture's

- **Issue / Symptom**: Painting from a reference with `sampleColors`, some strokes (in a batch, usually those along one edge) came out in the editor's leftover colour instead of the photo's.
- **Root Cause**: `set_tracing_image` fits the picture inside the canvas keeping its aspect ratio, so a canvas of another shape has margins it does not cover. `sampleTracingColor` returns null for a point in a margin, or exactly on the far edge (`u >= width`), and the stroke then falls back to the editor colour without saying so.
- **Solution / Workaround**: Make the canvas the picture's shape, keep stroke starts inside the image (`get_guides` gives `tracing.rect`), or pass `color` for strokes outside it. The `pixerate-paint-from-reference` skill says so; its eval fixtures use a reference of the canvas's shape.
- **Update (#1118)**: `trace_image_strokes` avoids it: it fits a `png` as `set_tracing_image` does, never seeds in the margins, and gives every stroke a `color`.
