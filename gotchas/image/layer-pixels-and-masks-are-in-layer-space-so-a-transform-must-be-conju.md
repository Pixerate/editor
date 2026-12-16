# [core/image-editor] Layer Pixels and Masks Are in Layer Space, So a Transform Must Be Conjugated by the Offset

- **Issue / Symptom**: A layer moved with `offset_layer` jumped when it was transformed, and an unlinked mask moved with its layer.
- **Root Cause**: A pixel layer's surface and its mask are stored in layer space (document = layer + `offset`). The transform's frame and corners are in document pixels.
- **Solution / Workaround**: `FreeTransformSession` resamples each part through `T(offset) · H · T(−offset)` and keeps the offset. `offsetLayer` translates an unlinked mask (`linked: false`) by the opposite move, so it stays where it is in the document. Tests reading pixels must subtract the layer's offset (`pixelAt` in `tests/image-free-transform.test.ts`).
