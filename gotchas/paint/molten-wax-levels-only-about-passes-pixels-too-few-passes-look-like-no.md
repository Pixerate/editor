# [core/paint-editor] Molten Wax Levels Only About √passes Pixels: Too Few Passes Look Like Nothing Happened

- **Issue / Symptom**: The first encaustic melt (2 passes per `paint_heat`, flux 0.125) changed the relief so little that a lit render looked the same before and after heating.
- **Root Cause**: Each pass exchanges height only between four-neighbour pairs, like a diffusion step, so after `n` passes the relief is smoothed over a radius of roughly √n pixels. Brush ridges a few pixels wide need tens of passes to level, and the flux can't go past 0.25 without the explicit step overshooting.
- **Solution / Workaround**: `meltWax` uses flux 0.24 and 12 passes per `paint_heat` (up to `MAX_WAX_PASSES` 32 for `advance_heat`, two per step); at about 10 ms per heat call that is cheap. A new heat-driven flow effect should be tuned by looking at a lit render, not at pixel deltas, and its pass count chosen for the feature size it must level.
