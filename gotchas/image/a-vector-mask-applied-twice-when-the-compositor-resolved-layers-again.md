# [image-editor] A Vector Mask Applied Twice When the Compositor Resolved Layers Again

- **Issue / Symptom**: A vector mask at density 0.5 showed the layer at a quarter opacity instead of half.
- **Root Cause**: `LayerCompositor` turns each layer with a vector mask into a copy whose raster `mask` already includes the path (`resolveVectorMasks`), in `composite`, `compositeTiles` and `tile`. The base `composite` calls `this.compositeTiles`, which is overridden, so the stack was resolved twice. The copy still had `vectorMask`, so the second pass multiplied the path in again.
- **Solution / Workaround**: The resolved copy deletes `vectorMask`, so resolving again is a no-op. Any future step that turns a layer property into its raster mask (or anything else the engine reads) must remove the property it consumed, because entry points that override each other can run the step more than once.
