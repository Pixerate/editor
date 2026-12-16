# [core/paint-editor] A Facet Patch Can't Remove Anything, and the Editor Must Replace, Not Merge

- **Issue / Symptom**: Two problems. `set_brush { paint: null }` used to drop a brush's own gradient, but facet patches only merge. And after the brush editor changed a stamp tip back to round, the old `tip.stamps` came back.
- **Root Cause**: `mergeBrushPatch` lays objects over objects; leaving a key out keeps its value. The editor sends the whole brush, and merging it over the active brush keeps every key the new brush no longer has.
- **Solution / Workaround**: `set_brush` takes `unset` (as `update_brush` does): `unset: ['colour']` drops the gradient. The brush editor calls `setBrushSpec` (a whole brush, replaced) instead of `setBrushFacets` (a patch). `setBrushEditorValue` starts a facet afresh when its kind changes (marks kind, tip shape, mark or tool).
