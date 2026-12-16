# [core/image-editor] A Command Built From Other Commands Must Run in `asOneStep`

- **Issue / Symptom**: Paste Into (a new layer, then its mask), Cut (copy, then clear) and a smart filter added with a selection (the filter, then its mask) took two undo steps. One undo left a layer without its mask, or a filter whose mask had already gone.
- **Root Cause**: Each public command (`addPixelLayer`, `addLayerMask`, `clearPixels`, `setSmartFilterMask`) records its own history step through `commitLayers`. `setSmartFilterMask`'s `commitToHistory = false` does not help when the step before it was recorded by a different call.
- **Solution / Workaround**: Wrap the calls in the controller's private `asOneStep(fn)`. It records one step before `fn`, and `recordHistory` is a no-op while it runs. If `fn` throws, the step is dropped and the state is restored, so a failure never leaves half a change. Test each composite command with a single `undo()`.
