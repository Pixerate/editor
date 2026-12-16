# [core/image-editor] Quick Mask Painting Writes the Selection, Not a Layer

- **Issue / Symptom**: In Quick Mask mode, paint results report `layerId: 'quick-mask'`, which `getLayer` does not know. Code that looks up the painted layer from a result, or that limits a stroke by the selection, goes wrong.
- **Root Cause**: The `quick-mask` paint target (`LayerTarget`) is the selection as a 1-channel surface. `_strokeUpdate`, `_strokeCommit` and `fillOrClear` turn the painted surface back into `state.selection`, and undo restores it from the history entry's `selection`. The selection must not clip strokes on this target, because it is what is being painted.
- **Solution / Workaround**: Check `channel === 'quick-mask'` (or `QUICK_MASK_TARGET`) before using a result's `layerId`. New paint paths that commit through `withSurface` must branch on `quick-mask` the same way. Quick Mask surfaces are always 8-bit, even in 16- and 32-bit documents.
