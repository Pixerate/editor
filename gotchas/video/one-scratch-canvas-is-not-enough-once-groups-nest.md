# [core/video-editor] One Scratch Canvas Is Not Enough Once Groups Nest

- **Issue / Symptom**: With one shared offscreen canvas, a LUT layer inside a compound (or a compound inside a compound) would clear the very canvas its parent compound is being drawn on.
- **Root Cause**: `drawVideoFrame` needs an offscreen canvas for each compound level being drawn and one for a LUT layer at that level, all at the same time.
- **Solution / Workaround**: `VideoDrawOptions.scratch(width, height, slot)` takes a slot: `2 × depth` for a compound's layers and `2 × depth + 1` for a LUT layer at that depth. Return one canvas per slot (`VideoPreviewEngine` keeps a map). A host scratch that ignores the slot still works for LUTs on projects without compounds.
