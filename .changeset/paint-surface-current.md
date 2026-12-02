---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Surfaces can set a current for wet paint (#962). `set_surface` takes `flow: { kind, strength?, angle?, clockwise?, scale?, seed? }` (the `set_flow_map` fields; a surface's current has no `center`, so swirl and radial currents turn about the canvas centre). The new Whirlpool basin field surface carries wet paint round the centre. The current is the flow map of every wet layer without its own, new layers included; a layer's own `set_flow_map` wins, and `none` hands it back to the current. It undoes, redoes, saves and loads with the surface, survives `extendCanvas`, gets a `flow.strength` surface slider, and `get_wet_paint` reports `surfaceFlow`. Ported to Swift.
