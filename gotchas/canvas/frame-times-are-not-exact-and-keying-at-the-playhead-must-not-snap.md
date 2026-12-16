# [core/canvas] Frame Times Are Not Exact, and Keying at the Playhead Must Not Snap

- **Issue / Symptom**: A keyframe recorded at 500 ms was stored as `500.00000000000006`, so it no longer matched refs at 500. Pressing "Add keyframe" with the playhead at 250 ms keyed 233.333 ms.
- **Root Cause**: `Math.round(t / (1000 / fps)) * (1000 / fps)` is not exact in binary floating point. Snapping every keyed time to a frame moves keys the user placed deliberately.
- **Solution / Workaround**: `snapTimeToFrame` rounds its result to a microsecond, and refs compare times with `ANIMATION_TIME_EPSILON`. Only keyframe drags snap to frames, when no other target is in range. Keys at the playhead use the playhead time unchanged.
