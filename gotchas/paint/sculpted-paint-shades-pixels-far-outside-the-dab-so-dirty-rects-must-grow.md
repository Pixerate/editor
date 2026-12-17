# [Paint/Thick] Sculpted paint shades pixels far outside the dab, so dirty rectangles must grow

- **Issue / Symptom**: With `impasto.sculpt > 0`, a live stroke repainted only the dab rectangles, so the cast shadow (and cavity AO) it throws onto nearby paint or bare canvas showed up late or stayed stale until something redrew the whole canvas.
- **Root Cause**: `lightTile` traces each pixel's shadow ray up to `SCULPT_SHADOW_STEPS` (26 px) towards the light and samples an 8 px AO ring, so changing a sculpted pixel changes the lighting of pixels that far away. The view repaints only the rectangles from `takeDirty()` / `dirtySince()`, which are the dabs' own rectangles.
- **Solution / Workaround**: `emit()` grows every dirty rectangle by `SCULPT_LIGHT_REACH` whenever any layer, or the stroke in progress, has sculpted paint (`sculptPresent()` in `controller.ts` and `ControllerLiveStroke.swift`). If the shadow or AO reach grows, keep `SCULPT_LIGHT_REACH` in step with it.
