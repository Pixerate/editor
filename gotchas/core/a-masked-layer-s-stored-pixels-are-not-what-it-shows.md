# [core] A Masked Layer's Stored Pixels Are Not What It Shows

- **Area**: `extractNormalizedLayerItems`, `separateSubject` (image editor)
- **Symptom**: After Separate Subject, a host's layer list (Pixerate's image node composition layers) showed the subject layer as a whole copy of the photo, though the editor showed only the subject.
- **Root Cause**: Separate Subject's subject is a duplicate of the source layer (for a photo, the document-backed Background) with a mask from the selection. The layer items took each layer's stored pixels, or the document image for a `source: 'document'` layer, and ignored masks. Layer via Copy bakes the selected pixels, so it looked right.
- **Solution**: Items for masked pixel layers use `controller.getMaskedLayerImage(id)`: the layer's pixels through its raster and vector masks, cropped to what shows, cached per layer object. Anything that turns layers into images outside the compositor must apply masks the same way.
