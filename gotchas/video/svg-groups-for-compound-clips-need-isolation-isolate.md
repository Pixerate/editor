# [core/video-editor] SVG Groups for Compound Clips Need `isolation: isolate`

- **Issue / Symptom**: Without it, a screened clip inside a compound clip lightens the picture beneath the compound in SVG frames, not just the compound's own layers.
- **Root Cause**: `mix-blend-mode` blends with everything behind it up to the nearest isolated group. A plain `<g>` is not isolated unless something on it (opacity < 1, a filter, a blend mode) creates a stacking context, so a compound at full opacity with no grade let its children blend through.
- **Solution / Workaround**: `videoFrameToSvg` always puts `isolation:isolate` on a compound's `<g>`. The canvas does the same by drawing the compound's layers on their own scratch canvas.
