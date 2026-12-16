# [core/vector] An Instance's Transform Scales, So Draw It Through a Group Whose Transform Stays Rigid

- **Issue / Symptom**: Strokes in scaled instances hit-tested at the wrong width, and filters and distance tolerances were off.
- **Root Cause**: Everything else in the editor relies on rigid node transforms (local distances are document distances). An instance is the one node whose transform may scale and skew.
- **Solution / Workaround**: `vectorInstanceGroup` splits the instance's matrix with `decomposeRigid`: the rotation goes on the drawn group, the scale and skew are baked into the art (`transformVectorNode`), and strokes are multiplied by √|det| unless `scaleStrokes` is false. Everything downstream sees ordinary nodes. Anything that reads `nodeMatrix(instance)` directly (it is the full matrix) must go through `vectorInstanceDrawn` instead, as `vectorChildAppearanceShapes` and the overlay outline do.
