# [core/animation-editor] A Path-Fitted Vector Effect Is Placed at Its viewBox Origin, Not Fitted

- **Issue / Symptom**: A vector effect run along a path node (`add_vector_effect` `path: { node }`) landed off the node when fitted into a box: straight paths have a zero-height box (scale 0), and the effect's own padding shifted it.
- **Root Cause**: `parseVectorSvg` moves the viewBox origin to 0, and `motionPartsFromVectorEffect` fitted the picture into a box. An effect given a path in artwork units already draws in artwork units, with its viewBox around the path.
- **Solution / Workaround**: `motionPartsFromVectorEffect(…, 'viewBox')` places the picture at scale 1 with its viewBox origin where the SVG says. `addVectorEffect` uses it for `path: { node }` unless a box is given.
