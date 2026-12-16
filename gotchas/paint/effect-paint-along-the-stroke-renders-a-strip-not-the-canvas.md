# [core/paint-editor] Effect Paint Along the Stroke Renders a Strip, Not the Canvas

- **Issue / Symptom**: A stroke-mapped effect (`map: { by: 'stroke' }`) sampled from the canvas-sized render showed the canvas pattern, not one that follows the stroke.
- **Root Cause**: The effect cache keyed renders by source and checked them against the canvas size.
- **Solution / Workaround**: `effectPaintSize` renders a mapped effect as a `length × 256` strip, the cache key includes `map`, and `EffectPaintPixels.map` tells the samplers to read (distance along the stroke, place across the tip) from each dab's `travel`, `direction` and `radius` (`sampleEffectField` / `sampleEffectAt` with a dab). Particle and bristle marks use their pen dab. Scaled replays scale `length` in `varyStroke`.
