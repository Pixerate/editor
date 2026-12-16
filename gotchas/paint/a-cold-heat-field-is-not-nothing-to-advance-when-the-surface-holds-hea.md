# [core|swift/paint] A Cold Heat Field Is Not Nothing to Advance When the Surface Holds Heat (#963)

- **Issue / Symptom**: With a surface holding heat sources, `clear_heat` then `advance_heat` returned all zeros and the hotplate stayed cold, and sources applied only at the end of a long `advance_heat` let the field cool between them.
- **Root Cause**: `advanceHeat` returned early when there was no heat field or its peak was 0, and `advanceHeatField` swaps two buffers each step, so holding the sources on `field.cells` after the loop misses every step but the last.
- **Solution / Workaround**: `advanceHeat` reads the sources (`surfaceHeatSources`) first and creates a field when the canvas is cold but the surface holds heat. `advanceHeatField(field, steps, sources)` holds them on the step's output buffer (`src` after the swap) inside the loop. `clear_heat` stays an undo step that cools everything; the sources warm it again on the next `advance_heat`, which is what a hotplate does.
