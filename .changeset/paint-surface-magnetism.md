---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Paint surfaces can set `magnetism` (#963): the painting's magnets then pull every wet layer's ordinary paint towards them (or push it away below 0), not only ferrofluid, and follow magnets added later. New catalog entry `lodestone-board`, `set_surface` `magnetism`, a Magnetism surface slider, and `surfaceMagnetism` in `get_wet_paint`.
