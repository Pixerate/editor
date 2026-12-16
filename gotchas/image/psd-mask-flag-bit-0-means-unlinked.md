# [core/image-editor] PSD Mask Flag Bit 0 Means "Unlinked"

- **Issue / Symptom**: Photoshop's mask link (the chain icon) had no field in our model, so an unlinked mask came back linked after a round trip.
- **Root Cause**: The PSD layer-mask flags document bit 0 as "position relative to layer". Photoshop sets it when the mask is unlinked; photocraft reads `linked = flags & 1 == 0`.
- **Solution / Workaround**: `RasterMask.linked === false` maps to `MASK_FLAG_UNLINKED` on import and export, and to `linked: false` in saved documents. Missing means linked.
