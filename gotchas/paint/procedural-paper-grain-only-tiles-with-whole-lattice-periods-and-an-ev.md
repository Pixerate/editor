# [core/paint-editor] Procedural Paper Grain Only Tiles With Whole Lattice Periods and an Even Thread Count

- **Issue / Symptom**: Generated paper showed a visible seam every 256 px: fibre and streak patterns (charcoal paper, gesso) broke at the tile edge, and the canvas weave flipped from over to under across it.
- **Root Cause**: Value noise wraps only when every octave's lattice has a whole number of cells across the tile. Stretching the coordinates (`x / stretch`) to make fibres leaves a fractional period. The weave alternates by `(column + row) % 2`, which only lines up with the next tile when the number of threads across it is even.
- **Solution / Workaround**: `TileableNoise` takes separate cell counts per axis (`cellsX`, `cellsY`) instead of a stretch, and the canvas and linen patterns round the thread count to an even number. The paper test checks `at(x + 256, y) === at(x, y)` for every pattern; keep it when you add one.
