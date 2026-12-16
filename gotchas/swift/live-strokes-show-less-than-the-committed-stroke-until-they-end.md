# [swift] Live Strokes Show Less Than the Committed Stroke Until They End
- **Issue / Symptom**: The composite drawn while a `beginStroke` session was open didn't equal the pixels after `end()`, although the ended stroke matched `paint_stroke` exactly.
- **Root Cause**: Smoothing and spacing hold back the tail of the stroke until `finish()` (the TS session works the same way), so the last dabs are only laid when the pen lifts.
- **Solution / Workaround**: Compare live and `paint_stroke` pixels after `end()`. Tests check that the open stroke shows some paint, not all of it. Pushing samples one at a time or in coalesced batches gives the same committed pixels as one `paint_stroke` call with the recorded points and seed (`PaintLiveStrokeTests`, `PaintEditorModelTests`).
