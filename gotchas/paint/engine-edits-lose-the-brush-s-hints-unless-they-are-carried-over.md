# [core/paint-editor] Engine Edits Lose the Brush's Hints Unless They Are Carried Over

- **Issue / Symptom**: Editing a highlighter's size with a slider (`setBrush({ tip: { size } })`, the engine form) and saving it lost its variety, palette and `light.spill` radius of 0. A saved highlighter then spilled light again in hosts that apply the hint.
- **Root Cause**: `migrateBrushV1` builds facets from what the engine reads. Medium, variety, description, tags, suggested colours, light spill and glow, and motion hints aren't in the engine brush.
- **Solution / Workaround**: `brushSpecOf(next, from)` migrates the edited brush and carries the hints over from the facets it was edited from. It keeps them only if the brush still resolves to the same engine brush (a wet variety on a dab brush would change it). The controller keeps the active brush's facets next to its engine form, and uses them for `getBrushSpec()` and saving.
