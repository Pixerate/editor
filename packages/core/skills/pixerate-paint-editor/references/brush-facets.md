# Brush facets in the paint editor

`set_brush`, `paint_stroke` `brush` and `update_stroke` `brush` take the brush library's facets
(see `pixerate-brushes`). `get_brush` returns a brush as facets plus the `engine` it paints with.
The engine's flat settings (`particle`, `impasto`, `behavior`, `paint`…) are not arguments any
more; this is where each one went.

| Engine setting | Facet |
| --- | --- |
| Tip size, hardness, spacing, angle, roundness, opacity, flow, blend | `tip` |
| Smoothing, pressure, tilt, velocity, jitter, scatter, rotation, dabs per step (`count`), random `flip` | `dynamics` |
| Image tip | `tip` `{ shape: 'stamp', stamps: ['source:<id>'] }` (an image source from `add_brush_source`) |
| Texture inside the tip | `tip.grain` `{ source: 'sanded' or 'source:<id>', mode: 'texturised' or 'moving', scale, depth, contrast, invert }` |
| Grain, pick-up and mix (behavior), blender and smudge strength | `behaviour` (`grain`, `exchange`, `strength`, `distance`, `length`, `mixing`) |
| Mixer Brush reservoir | `behaviour.exchange.reservoir` (`load`, `refill`, `loadsColour`) |
| Wet engine (medium, water, pigment, body…) | `behaviour.surface` `wet` and `behaviour.wet` |
| Impasto (thickness, gloss, metallic, rim, clarity…) | `behaviour.surface` `thick` and `behaviour.thick` |
| Particle settings | `marks` `{ kind: 'particles', physics, render, count… }`; textured dots are `tip.stamps` on a `stamp` tip |
| Vortex paint | `marks` `{ kind: 'vortex', reach, turns, pull, direction, ink, duration }` |
| Portal paint | `marks` `{ kind: 'portal' }`: lays no paint, makes a portal (path plus tip width, at most 6); preset `portal-paint` |
| Sticker spray | `marks` `{ kind: 'objects', density… }` and `tip.stamps` (sticker refs) |
| Antimatter blasts | `marks` `{ kind: 'antimatter', blastRadius, blastSpacing, threshold, invert, invertMode, scorch, annihilate, sparks, sparkReach, crater, duration }` |
| Bristles | `tip.shape` `bristle` and `tip.bristle` |
| A brush's own gradient (paint) | `colour.default` (a gradient); `unset: ['colour']` drops it |
| Light | `light` (`amount`, `pressure`) |
| Live reaction-diffusion patterns in wet paint | `livePatterns` (`pattern`: `spots` / `stripes` / `coral` / `maze` / `worms`, `feed`, `kill`, `scale`, `contrast`, `secondColor`, `relief`); `unset: ['livePatterns']` drops it |
| UV-fluorescent ink (glows under `set_uv_light`, optional invisible ink) | `fluorescence` (`amount` 0..1, `invisible`); `unset: ['fluorescence']` drops it |
| Thermochromic ink (shifts toward `hotColor` where `paint_heat` warms the canvas) | `thermochromic` (`hotColor` `#rrggbb`, `threshold` 0.05..0.95); `unset: ['thermochromic']` drops it |
| Thin-film iridescence | `iridescence` (`thickness` 100..1000 nm, `pressureToThickness` 0..1, `ior` 1.2..2.0, `contour` 0..1 oil-slick swirls, `settle` 0..10 s the film flows after the stroke); `unset: ['iridescence']` drops it |
| Gradient that cycles after the stroke (rainbow spin) | `motion` (`cycleDuration` 0..10 s, `cycleTurns` 0.25..20) with a gradient `colour.default` or `paint`; view only, it settles on the painted gradient |
| Glitter (mirror flakes that sparkle with the view tilt) | `glitter` (`amount` 0..1, `size` 1.5 / 3 / 6 / 10 px, `holographic`); `unset: ['glitter']` drops it |
| Puff paint (swells into matte foam when heated) | `puff` (`expansion` 0..1, `threshold` 0.05..0.95, `foam` 0..1, `instant` true to puff as each stroke finishes, without heat; thick paint only); `unset: ['puff']` drops it |
| Ghost paint (linger, smear) | `ghost` (`linger`, `smear`); `unset: ['ghost']` drops it |
| Ferrofluid | `ferro` (`amount` 0..1 or numeric shorthand, `wavelength` 4..64 px, `threshold` 0..1); `unset: ['ferro']` drops it |
| Biopaint (mycelial ink) | `culture` (`species`: `'mycelium'`, `reach` 1..100, `branching` 0..1, `wander` 0..1, `appetite` 0..1, `digest` 0..1, `fuse` 0..1, `thickness` 0.02..0.5, `glow` 0..1); `culture: null` or `unset: ['culture']` drops it |
| Echo paint | `echo` (`count` 1..8, `delay` 0.1..10 s, `decay` 0..0.9, `dx` / `dy` px, `rotate` degrees, `scale` 0.5..1.5): the stroke repeats on the echo clock (`advance_echoes`); dry mark brushes only; `echo: null` or `unset: ['echo']` drops it |

## Examples

- A softer, bigger airbrush for one stroke: `paint_stroke` `{ brushId: "airbrush", brush: { tip:
  { size: 80, hardness: 0 } }, points }`.
- A dirty round that picks up more: `set_brush` `{ id: "dirty-round", behaviour: { exchange: {
  pickup: 0.5, mix: 0.6 } } }`.
- Elastic ribbons with star dots: `set_brush` `{ id: "spring-ink", tip: { shape: "stamp", stamps:
  ["editor:star"] }, marks: { kind: "particles", physics: "elastic", render: "ribbon" } }`.
- A brush's own gradient off again: `set_brush` `{ unset: ["colour"] }`.
