# [core/paint-editor] Perspective Snapping Must Be Applied Before a Stroke Is Recorded

- **Issue / Symptom**: Replaying a stroke painted with perspective snapping wobbled off the guide line, or snapped to a different vanishing point after the guide moved.
- **Root Cause**: A replay feeds the recorded points back in. If the raw pointer samples were recorded, the replay either had to re-snap (to whatever the guide is now) or painted the unsnapped path.
- **Solution / Workaround**: The snapper runs as the session's `inputFilter`, before the samples are painted and pushed to `session.points`, so recordings hold the snapped path and replays never snap. Symmetry is the opposite: the stroke records its raw path plus the copies as affine maps (`copies`), so a varied replay can conjugate them and stay symmetric about the moved centre.
