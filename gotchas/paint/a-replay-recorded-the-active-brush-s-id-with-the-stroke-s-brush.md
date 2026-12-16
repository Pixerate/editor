# [core|swift/paint-editor] A Replay Recorded the Active Brush's Id With the Stroke's Brush

- **Issue / Symptom**: After `replay_strokes`, `list_strokes` showed the replayed stroke with `brushId: "pencil-6b"` (whatever brush was active) but `brushName: "Antimatter"`. Seen in `antimatter-fuel-targets`; TS and Swift agreed, so the scenario recorded the wrong id.
- **Root Cause**: Replays pass the whole recorded brush as `PaintStrokeInit.brush` (Swift: `fixedBrush`) with no `brushId`. `strokeBrush` lays per-stroke brush changes over `brushId` or the active brush and stamps that brush's id on the result, which is right for changes but wrong for a whole brush.
- **Solution / Workaround**: `strokeBrush` keeps the given brush's own (valid) id when no `brushId` is passed. When a scenario shows a field that disagrees with its neighbours, check where it is stamped; agreement between ports only proves the port is faithful.
