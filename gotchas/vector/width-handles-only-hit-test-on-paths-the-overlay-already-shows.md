# [core/vector] Width Handles Only Hit-Test on Paths the Overlay Already Shows

- **Issue / Symptom**: A width-tool press or double-click on a width point added a new point (or opened the editor on a stroke spot) instead of grabbing the existing one, when no pointer move had hovered the path first (tests, touch, a double-click straight after a tool switch).
- **Root Cause**: `getVectorWidthHandles` lists the points of the hovered, selected and dragged paths only, and `hitWidthHandle` searched that list.
- **Solution / Workaround**: `hitWidthHandle` falls back to the points of the stroke under the pointer (`strokeSpotAt`) when the shown ones miss. Keep any new width gesture going through it rather than `getVectorWidthHandles(state)` directly.
