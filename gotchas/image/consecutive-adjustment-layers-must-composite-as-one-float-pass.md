# [core/image-editor] Consecutive Adjustment Layers Must Composite as One Float Pass

- **Issue / Symptom**: Rounding to 8 bits after every adjustment layer made migrated documents with several adjustment layers differ by one level in places.
- **Root Cause**: `applyAdjustmentLayers` evaluates the whole stack in float per pixel and rounds once at the end.
- **Solution / Workaround**: The compositor groups adjacent, unclipped adjustment layers into one step and calls `applyAdjustmentLayers` with all of them (masks as per-layer coverage planes). The prefix cache works per step, so its checkpoints sit at run boundaries.
