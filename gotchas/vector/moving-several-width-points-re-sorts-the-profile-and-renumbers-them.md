# [core/vector] Moving Several Width Points Re-Sorts the Profile and Renumbers Them

- **Issue / Symptom**: After a multi-point move (or a copy, or `setWidthPoint` with a new `t`) the selection pointed at the wrong points, or a step's two halves swapped.
- **Root Cause**: Width points are addressed by index into a profile kept sorted by `t`; a group move or a copy can pass other points. `setWidthPoint` from `width.ts` clamps a single point between its neighbours to keep indices stable, but group moves and the numeric editor deliberately don't.
- **Solution / Workaround**: Sort stably with the old index as the tie-break and carry an old → new map (`shiftWidthPoints` in `controller.ts`, `drag.renumber`); insert copies and moved points with `insertWidthPoint(…, { step: true })` and use the returned index. Undo restores the profile but not the selection, so `restore` drops selected refs whose index no longer exists and closes the width-point editor.
