# [core/image-editor] A Stroke Must Recomposite From the Pre-Stroke Tile, Not the Last Live One

- **Issue / Symptom**: Compositing each new batch of dabs over the stroke's previous live result would paint overlaps twice, so strokes would go darker than their opacity.
- **Root Cause**: Stroke coverage is cumulative (build-up towards the opacity ceiling), and the stroke composites once at the stroke opacity. Compositing the coverage over pixels that already hold part of the stroke applies it again.
- **Solution / Workaround**: `PaintStrokeSession` keeps the pre-stroke surface. For each touched region it copies the pre-stroke pixels back into the live tile and composites the whole coverage there (`applyStrokeToTile` with `into` and `region`).
