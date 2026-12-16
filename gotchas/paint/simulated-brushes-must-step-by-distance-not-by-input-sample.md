# [core/paint-editor] Simulated Brushes Must Step by Distance, Not by Input Sample

- **Issue / Symptom**: A spring-ink line drawn with a mouse looked different from the same path painted by `paint_stroke`, and a replay did not match the original.
- **Root Cause**: Particle and bristle simulations advance a step per update; pointer events arrive at whatever rate the device sends them, so steps per pixel differed.
- **Solution / Workaround**: `MarkStroke` walks the smoothed path with a fine dab walk (about 1.5 px per step) and advances the simulation once per walked dab, so the number of steps depends only on the path. Randomness comes from `rand01(seed, index, stream)`. The test pushes the same points in chunks of three and compares the pixels.
