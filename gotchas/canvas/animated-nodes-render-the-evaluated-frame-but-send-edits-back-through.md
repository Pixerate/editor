# [core/canvas] Animated Nodes: Render the Evaluated Frame, but Send Edits Back Through `applyDisplayChanges`

- **Issue / Symptom**: Dragging an animated node in React Flow snapped it back on the next frame. Writing the evaluated values into the stored nodes baked one frame's values into the base, so scrubbing showed wrong values afterwards. Rotating a node through `style.transform` moved it to the flow origin.
- **Root Cause**: The canvas shows `applyAnimation(nodes, time)`, but xyflow reports changes against the nodes it renders. Applying those changes to the stored nodes either loses them (the animated value wins on the next frame) or stores evaluated values. xyflow positions nodes with `transform: translate(…)` on the same element as `node.style`, so a `transform` in the style replaces it.
- **Solution / Workaround**:
  - Render `display()` / `displayNodes` and pass edits through `applyDisplayChanges(applyNodeChanges(changes, displayNodes))`. It calls `recordAnimationChanges`, which keys animated properties at the playhead (all changed properties in record mode) and restores their stored values; other changes pass through.
  - The keying is one undo step that only restores `data.animation`, merged by tag while a drag continues.
  - Rotation and scale are written to the CSS individual transform properties `style.rotate` / `style.scale`, which compose with xyflow's `transform`.
  - Run `applyAnimation` after `resolveCanvasTokens`, never before.
