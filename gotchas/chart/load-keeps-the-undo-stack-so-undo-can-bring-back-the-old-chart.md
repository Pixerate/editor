# [core/chart] `load()` Keeps the Undo Stack, So Undo Can Bring Back the Old Chart

- **Issue / Symptom**: In the demo, loading a sample chart and pressing Undo replaced the sample with the previous chart from before an earlier drag.
- **Root Cause**: Edits record before / after snapshots of the whole spec; `load` swaps the spec without an undo step, so the next undo applies an older snapshot.
- **Solution / Workaround**: Call `load(spec, { clearHistory: true })` when it replaces the whole document (opening a file, switching samples). Without `clearHistory`, use it only to refresh the chart with equivalent data.
