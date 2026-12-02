---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Paint surfaces can carry deposit rules (#964): a `warp` (twist, pinch, bulge or wave) bends every new stroke as it is laid, and `mirrors` add copies of every new stroke about the canvas centre on top of the symmetry guide's (at most 63). Both are recorded in the stroke, so replay paints them unchanged. New catalog entries `whirl-card` and `hall-of-mirrors`, `set_surface` `warp` and `mirrors`, and surface sliders for warp strength and the mirror segments and rotation.
