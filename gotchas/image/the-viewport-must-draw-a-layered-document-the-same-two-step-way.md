# [core/image-editor] The Viewport Must Draw a Layered Document the Same Two-Step Way

- **Issue / Symptom**: At zooms other than 1, a few viewport pixels of a layered document differed by one level from the old render of the same pixels.
- **Root Cause**: The old path drew the rotated base canvas at scale 1, then scaled it into the viewport. Drawing the composite straight through rotation and scale in one `drawImage` samples differently on the GPU.
- **Solution / Workaround**: `layeredBase` in `renderer.ts` draws the composite into a cached base canvas through `baseProjection` (crop, rotation, flips at scale 1), then the viewport draws it with the same call the legacy path uses. Both paths are then identical at every zoom.
