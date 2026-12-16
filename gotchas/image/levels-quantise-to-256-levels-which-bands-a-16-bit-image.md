# [core/image-editor] Levels Quantise to 256 Levels, Which Bands a 16-bit Image

- **Issue / Symptom**: A strong Levels adjustment over a smooth 16-bit gradient came out with about thirty flat bands in the 16-bit composite.
- **Root Cause**: To match Photoshop at 8 bits, the Levels table rounds its input to whole levels and the stretch to whole steps (`LEVELS_QUANTUM`). Fed 16-bit values, that rounding throws the extra precision away. A default parameter hid a second bug: passing `undefined` to turn the rounding off brings the default back.
- **Solution / Workaround**: `compileAdjustmentLayer(layer, { deep: true })` builds Levels without the quantum (`toneLuts(layer, null)`), and `applyAdjustmentLayersFloat` (the deep compositor's filter run) uses those compiled ops through their own cache key. The 8-bit path is unchanged. Use `null`, not `undefined`, to switch off a parameter that has a default.
