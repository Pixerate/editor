# [core/brushes] `normalizeBrushSpec` Reads Gradients Leniently; Tools Must Check Them Strictly

- **Issue / Symptom**: `set_brush { colour: { default: <gradient with unsorted stops> } }` was accepted, and the stops were sorted silently. The old `set_brush { paint }` refused it with "sorted by offset".
- **Root Cause**: The normaliser reads documents, presets and libraries, where a fix-and-report is right. A tool argument should be refused.
- **Solution / Workaround**: The paint controller runs `readStrokePaint` (strict) on a gradient `colour.default` in `setBrushFacets`, `setBrushSpec` and `brushChanges` before normalising.
