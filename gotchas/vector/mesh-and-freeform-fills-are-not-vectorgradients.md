# [core/vector] Mesh and Freeform Fills Are Not `VectorGradient`s

- **Issue / Symptom**: A mesh or freeform fill disappeared after a transform, and code that read `fill.stops` crashed on it.
- **Root Cause**: `VectorPaint` now also holds `{ type: 'mesh' }` and `{ type: 'freeform' }` paints. They have points and colours, not stops, so `isVectorGradient` is false for them. Code that treated every paint object as a gradient, such as transform baking or blend colour distance, skipped them or broke.
- **Solution / Workaround**: Check `isVectorShadedPaint` (or `isVectorMeshGradient` / `isVectorFreeformGradient`) next to `isVectorGradient`. `transformVectorPaint` and `mapVectorPaint` move both kinds of point, and `vectorPaintToSvg` draws them as a pattern. Freeform is drawn as gradient strips, not flat cells: flat cells showed visible blocks at normal zoom.
