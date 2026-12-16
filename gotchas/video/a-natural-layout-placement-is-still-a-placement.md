# [core/video-editor] A Natural Layout Placement Is Still a Placement

- **Issue / Symptom**: In a `camera-full` range, `list_video_layouts` with a `time` reported no placement for the camera, so an agent (and an eval) could not tell the camera was laid out full frame.
- **Root Cause**: The resolver returned null for an identity placement (scale 1, no offset, full-frame window) as an optimisation, which also dropped the layer's `layout` info.
- **Solution / Workaround**: The steady `place` always returns a placement for a bound clip; only `videoLayoutSegments` (ffmpeg) maps a natural placement to null so it overlays at 0,0. A layout's mask replaces the clip's own mask while it is laid out, and none is set when the window is the full frame with no corners.
