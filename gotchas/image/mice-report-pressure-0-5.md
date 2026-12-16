# [react|svelte/image-editor] Mice Report Pressure 0.5

- **Issue / Symptom**: Strokes drawn with a mouse would come out at half size with "pressure controls size" on.
- **Root Cause**: Pointer Events report `pressure` 0.5 for a pressed mouse button (and 0 for a pen on `pointerup`).
- **Solution / Workaround**: `pointerPressure` uses the reported pressure only for `pointerType === 'pen'` with a value above 0, and 1 otherwise.
