---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Molten encaustic wax now runs out of its stroke. Where the heat passes its melt point, wax spreads onto neighbouring bare paper or ordinary paint, carrying its colour, height and settings, so those pixels become wax that melts, sets and reheats like any other. It keeps its volume, so it thins as it spreads, and stops once it is down to a floor set by the `encaustic.flow` setting (`waxRunFloor`: 3 height levels at flow 1, 33 at 0.5, 123 at 0). `Wax glaze` (flow 0.9) runs thin and far, `Encaustic wax` (0.6) a few pixels, `Wax stick` (0.45) a little, and `Beeswax impasto` (0.3) hardly leaves its stroke. On a tilted canvas (`set_canvas_tilt`) molten wax runs downhill. It still sets as it cools, and `clear_heat` sets it at once. `paint_heat` and `advance_heat` report `ran`, the pixels the wax ran onto, for each layer in `melted`. `meltWax`, `waxBytes`, `waxMeltOf`, `waxRunFloor`, `waxTilt` and `MAX_WAX_PASSES` are now exported from `@pixerate/editor/paint-editor`. The Swift engine matches the TypeScript pixels.
