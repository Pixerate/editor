# [core/video] A Split Ramp Plays Within a Fraction of a Millisecond, Not Exactly

- **Issue / Symptom**: After `split_clip` on a clip with an eased speed ramp (`timeRemap`) or eased keyframes, `videoFrameAt` gives source times that differ from before the split by up to ~1e-6 of the ramp's value span (under 0.001 ms on a few seconds of source). Exact-equality tests over frames fail.
- **Root Cause**: `splitVideoAnimatable` renormalises each half of a cubic-bezier ease into new control points, stored rounded to 6 decimals; the error scales with how far the value moves across the segment.
- **Solution / Workaround**: Compare split results with a tolerance well under a frame (the property test in `tests/video-editor-properties.test.ts` uses 0.05 ms). Also, edits may drop `in: 0` that a parsed project kept: compare with it defaulted.
