# [core/canvas] Stroking With a Width Larger Than the Curvature Radius Leaves Spurious Holes

- **Issue / Symptom**: Outline Stroke of a small circle with a thick stroke (or Offset Path growing a small curved shape) left a hole in the middle that the stroke really covers.
- **Root Cause**: The inner offset of a curve turns inside out where the offset distance exceeds its radius of curvature; its loops wind the other way, so the non-zero fill of the raw outline cancels to 0 there.
- **Solution / Workaround**: After normalising, drop a face (and its descendants) when a point deep inside it is closer to the source path than the offset distance: holes when growing or stroking, islands when insetting (`dropSpurious` in `packages/core/src/canvas/pathops/stroke.ts`). The deep point must be taken in the face (the ring minus its direct children); a ring's own interior can lie inside a legitimate hole, e.g. the middle of a stroked square.
