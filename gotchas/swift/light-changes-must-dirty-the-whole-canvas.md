# [swift] Light Changes Must Dirty the Whole Canvas
- **Issue / Symptom**: Emitting tile rectangles from `updateLights` looks like an easy win for lit wet layers, but would leave stale glow on the neighbouring tiles.
- **Root Cause**: Light spills past the tile it is painted in (`computeSpill` blurs it by `LightSpill.radius`), so a light change reaches pixels outside its tiles.
- **Solution / Workaround**: Keep `emit(nil)` in `updateLights`. Any narrower rectangle has to grow by the full reach of the spill blur.
