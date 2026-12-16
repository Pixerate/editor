# [core/image-editor] AI Results Must Be Computed From the Composite When They Become Layers

- **Issue / Symptom**: Sending the original source image to an inpainting hook in a layered document would give a result that ignores everything painted on the layers above. Added as a new layer on top, it would then hide those edits inside the selection.
- **Root Cause**: `toSourceDataURL()` is the Background's source, which the old replace flow needed because the result replaced that source.
- **Solution / Workaround**: `toAIInputDataURL(options)` returns the source in replace mode and the composite without annotations (`renderSourceView({ includeAnnotations: false })`) in new-layer mode. The editors call it with the same target they pass to `applyInpaintedImage` / `applyBackgroundRemovedImage`.
