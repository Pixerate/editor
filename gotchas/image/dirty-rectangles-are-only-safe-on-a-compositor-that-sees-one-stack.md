# [core/image-editor] Dirty Rectangles Are Only Safe on a Compositor That Sees One Stack

- **Issue / Symptom**: A design to recomposite only the dabs' rectangles during a stroke could leave stale pixels when the same compositor had meanwhile composited a different layer list (an export of chosen layers, `compositePixels`, a merge).
- **Root Cause**: The partial path copies the tile's previous result outside the dirty rectangle. That is only correct when the previous result was computed from the same stack, differing just inside the rectangle.
- **Solution / Workaround**: The viewport has its own `LayerCompositor`, and exports, `compositePixels`, merges and sampling use others. The controller's `pendingDirty` collects stroke rectangles and resets to `'all'` on any other change, so a render after, say, an opacity change never takes the partial path.
