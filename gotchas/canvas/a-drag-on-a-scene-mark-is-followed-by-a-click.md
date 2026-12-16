# [react|svelte/canvas] A Drag on a Scene Mark Is Followed by a Click

- **Issue / Symptom**: Dropping a dragged Gantt bar or quadrant point also selected it (or cleared the selection when the drop ended over the background).
- **Root Cause**: The browser fires `click` after `pointerup` on the element under the pointer, whether or not the pointer moved in between.
- **Solution / Workaround**: `MermaidFamilyScene` sets a `dragged` flag once the pointer travels past `DIAGRAM_DRAG_THRESHOLD` and swallows the next click. Drag coordinates go through `svg.getScreenCTM().inverse()`, so they stay right when the scene is drawn scaled; jsdom has no `getScreenCTM`, so tests fall back to client coordinates.
