# [core/image-editor] Stored Path Anchors Have No Smooth/Corner Type

- **Issue / Symptom**: Dragging one handle of a smooth anchor on a path, shape or vector mask bent it into a corner: the opposite handle stayed put.
- **Root Cause**: `normalizeSubpaths` (behind every path, shape and vector mask setter) kept only `x`, `y`, `in`, `out` and `corner`, so the vector editor's `type: 'smooth' | 'symmetric'` was gone by the next drag, and `moveAnchorHandle` treats an untyped anchor as a corner. Since #850 it keeps a `type` it is given, but most stored anchors (drawn ones, older documents) still have none.
- **Solution / Workaround**: Before moving a handle, give the anchor `type: a.type ?? inferAnchorType(a)` (handles in line count as smooth), then drop `type` from the result. `PathEditGesture` does this; Alt-drag still breaks the handles on purpose.
