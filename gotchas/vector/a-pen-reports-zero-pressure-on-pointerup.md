# [core/vector] A Pen Reports Zero Pressure on `pointerup`

- **Issue / Symptom**: Pencil strokes drawn with a pen always ended in a pinched tip.
- **Root Cause**: `PointerEvent.pressure` is 0 on `pointerup` (and for buttons released), and `pointerUp` replays the last position through `pointerMove`.
- **Solution / Workaround**: `pointerUp` drops `pressure` from the input it replays, and the pencil keeps the last pressure for points without one. A mouse reports 0.5 while a button is down, so recording is limited to `pointerType === 'pen'` unless `pencilPressure: 'all'`.
