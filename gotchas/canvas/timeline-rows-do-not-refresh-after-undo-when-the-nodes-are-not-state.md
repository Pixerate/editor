# [svelte/canvas] Timeline Rows Do Not Refresh After Undo When the Nodes Are Not `$state`

- **Issue / Symptom**: In tests (and apps that keep nodes in a plain variable or store), undoing a keyframe move left the Svelte timeline showing the moved diamonds.
- **Root Cause**: The rows are a `$derived` of `animation.timelineRows()`, which reads the nodes through `getNodes()`. Undo changes the nodes without changing the controller's state snapshot (time, selection and duration are equal), so nothing reactive was read.
- **Solution / Workaround**: `createCanvasAnimation` bumps a `revision` `$state` whenever it writes the nodes (edits, undo and redo all go through its `setNodes`). `<AnimationTimeline>` and `displayNodes` read `revision`. Changes made outside the rune need a `revision` prop bump or `refresh()`.
