---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Surfaces can hold heat sources (#963). `set_surface` takes `heat: [{ x, y, radius?, temperature? }]` (up to 16; radius 1..512 px, default 64; temperature 0..1, default 0.8), and the new Hotplate field surface holds one at its centre. The canvas warms around the sources at once, drying wet paint where it reaches the dry threshold, in the same undo step, and `advance_heat` holds them warm after every step so the heat field settles around them instead of cooling to nothing. Another surface stops holding them and their warmth cools. New `holdHeatSources`, `normalizeSurfaceHeat` and `surfaceHeatSources` helpers; `advanceHeatField` takes the sources to hold. Ported to Swift.
