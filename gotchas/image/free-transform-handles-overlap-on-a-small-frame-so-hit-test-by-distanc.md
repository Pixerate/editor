# [core/image-editor] Free Transform Handles Overlap on a Small Frame, So Hit-Test by Distance

- **Issue / Symptom**: Dragging a corner of a small layer moved the reference point instead of scaling.
- **Root Cause**: The hit tolerance is a fixed number of screen pixels (6), converted to document pixels by the zoom. On a frame a few dozen screen pixels across, the centre reference point and every handle are all within reach, and the reference point was tested first.
- **Solution / Workaround**: `FreeTransformTool.hit` returns the nearest handle within the tolerance, and the reference point only when it is strictly nearer. Ctrl/Cmd+T is reserved by some browsers (a new tab), so the editors also show Free Transform buttons in the Layers, Paint and Select tabs.
