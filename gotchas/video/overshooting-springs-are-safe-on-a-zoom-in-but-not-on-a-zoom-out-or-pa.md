# [core/video-editor] Overshooting Springs Are Safe on a Zoom In but Not on a Zoom Out or Pan

- **Issue / Symptom**: An under-damped spring (`gentle`, `quick`, `bouncy`) on every segment of an automatic zoom makes a zoom easing back to 1× briefly scale below 1, and a pan between clicks swing past its clamped centre, showing the background past the picture's edge.
- **Root Cause**: Interpolating scale, x and y with the same progress zooms about one fixed point. Overshooting further in shrinks the view toward that point, so it stays inside a view that already fits; overshooting a zoom out or a pan moves the view outside the picture.
- **Solution / Workaround**: `videoAutoZoomKeys` uses the chosen spring only on the zoom in, and the over-damped `slow` spring on pans and zoom outs. Keep any new framing animation's overshoot pointing inward.
