# [core/vector] PDF Viewers Show Hairlines Between Pattern Tiles

- **Issue / Symptom**: Conic, diamond, mesh and freeform fills in an exported PDF can show faint lines between their tiles in some viewers.
- **Root Cause**: These paints have no PDF shading equivalent here, so the PDF draws them as many abutting tiles, and each tile's edge is anti-aliased on its own. Overlap only hides the seams in some cases: a later tile covers an earlier one where they overlap, but not the gap anti-aliasing leaves along wedge edges.
- **Solution / Workaround**: Linear and radial gradients are exact PDF shadings, so prefer them for print. For the other kinds, accept the seams or expand the appearance first. A future fix could write conic gradients as a type 1 (function-based) shading.
