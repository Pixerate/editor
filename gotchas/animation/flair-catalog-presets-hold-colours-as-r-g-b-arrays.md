# [core/animation-editor] Flair Catalog Presets Hold Colours as `[r, g, b]` Arrays

- **Issue / Symptom**: Scenes imported from real Flair catalog effects (`checkbox`, `bookmark`…) had presets whose values were arrays like `[0.13, 0.7, 0.4]`, although `MotionPreset.values` expects colour strings.
- **Root Cause**: Flair's `EffectPreset.values` are `ControlValue`s. For colour controls these are channel arrays from 0 to 1, which Flair turns into hex with `rgbToHex`. The editor's mirror type assumed hex strings.
- **Solution / Workaround**: `fromFlairVectorEffect` converts arrays the same way Flair does: each channel is clamped to 0–1, multiplied by 255, rounded and written as hex. `FlairVectorEffect.presets` now types both forms.
