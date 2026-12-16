# [swift] Replayed and Brushed-Path Strokes Record the Active Brush's Id
- **Issue / Symptom**: `replay_strokes` and `stroke_path` results had a different `brushId` from the TS recordings.
- **Root Cause**: In TS, a replay paints each recorded brush through the controller's active brush session, so the stroke it records takes the active brush's id with the recorded settings. Building the brush straight from the record keeps the old id.
- **Solution / Workaround**: Do what the TS does: normalize the recorded brush on top of the active one (`renormalized`) before painting, and record the active id.
