---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Surfaces can set a tilt bias for wet paint (#963). `set_surface` takes `tilt: { angle, direction }`, and the new Slanted easel field surface slants its paper 20° towards the bottom. The bias adds to the canvas tilt (`set_canvas_tilt`, which tablet hosts drive from the accelerometer) as a vector, so a slanted ground keeps working however the device is held. `get_wet_paint` reports `surfaceTilt` and the `effectiveTilt` the water follows when the surface sets one. It undoes, redoes, saves and loads with the surface, and gets `tilt.angle` / `tilt.direction` surface sliders. New `combineTilt` in the wet model. Ported to Swift.
