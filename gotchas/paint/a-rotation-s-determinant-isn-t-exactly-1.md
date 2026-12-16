# [core/paint-editor] A Rotation's Determinant Isn't Exactly 1

- **Issue / Symptom**: Rotating a stroke (`edit_stroke_points` transform, `replay_strokes` rotate) changed its brush size from 40 to 39.999….
- **Root Cause**: `varyStroke` scales the brush by √|det| of the affine map, which for cos/sin rotations is 1 only up to rounding.
- **Solution / Workaround**: Treat |√det − 1| < 1e-9 as 1 in `varyStroke`.
