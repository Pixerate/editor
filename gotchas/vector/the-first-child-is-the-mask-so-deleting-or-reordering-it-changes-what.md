# [core/vector] The First Child Is the Mask, So Deleting or Reordering It Changes What Masks

- **Issue / Symptom**: Deleting a clip group's mask turned the bottom content shape into the new clip, and Send to Back inside a mask group swapped the mask.
- **Root Cause**: The model has no mask flag on the child: a mask group's first child is its mask (figcraft's `is_mask` masks the siblings above it instead).
- **Solution / Workaround**: `removeNodes` (delete, cut) clears `mask` on a group whose mask it removes, so the contents draw whole. Reordering inside a mask group is allowed and documented (it is how a different object becomes the mask); Make Clipping Mask moves the chosen mask to the bottom, and Release puts it back on top.
