# [core/canvas] CSS Cannot Reproduce OKLab Colour Tweens or Split `x` / `y` Timing

- **Issue / Symptom**: Exported CSS animations faded colours through a different (muddier) midpoint than the canvas. When `x` and `y` had different easings, one of them followed the wrong curve.
- **Root Cause**: CSS keyframes interpolate colours in sRGB and cannot choose a space. `translate` takes both axes, and a keyframe block has one `animation-timing-function` for every property in it.
- **Solution / Workaround**: Export one `@keyframes` per CSS property, so each track keeps its own per-segment easing. Use `rotate` / `scale` / `translate` instead of a combined `transform`. Colour segments between different colours, `x` / `y` pairs whose key times or easings differ, and motion paths are sampled at `sampleFps` with linear timing and reported as `exact: false`.
