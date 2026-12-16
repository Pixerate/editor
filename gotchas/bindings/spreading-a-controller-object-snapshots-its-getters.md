# [react/svelte] Spreading a Controller Object Snapshots Its Getters

- **Issue / Symptom**: `useCanvasAutoLayout(...).hasPending` (and `guides` before it was re-declared) never changed after the first render.
- **Root Cause**: `{ ...controller }` copies the *value* a getter returns at spread time, not the getter.
- **Solution / Workaround**: Re-declare live properties as getters (or state) on the object the hook / rune returns after the spread, as `useCanvasAutoLayout` and `createCanvasAutoLayout` do for `hasPending` and `guides`.
