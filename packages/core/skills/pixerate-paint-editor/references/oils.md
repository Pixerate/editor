# Oils and thick paint

- **Wet oil** (`oil-round`, `oil-flat`; any wet brush with `wet.medium: "oil"`) runs on the wet
  simulation as a thick, slow-drying medium: it barely flows, stays wet for minutes of simulated
  time, and the brush picks up and mixes the wet oil it meets (`behavior.pickup` / `mix`), so
  colours blend on the canvas. A layer takes the medium's wet settings the first time it holds
  wet paint; keep oil and watercolour on separate layers. `set_instant_dry` on makes every wet
  stroke dry as it ends (strokes stay exactly as laid).
- **Thick paint** (`engine: "impasto"`, category `impasto`) gives a layer relief (height) and
  material (gloss, metallic) next to its colour, lit at render time by `set_lighting`
  (azimuth, elevation, relief). Tools: `impasto-brush` (bristle ridges), `paint-tube` (blobs),
  `palette-knife` (scrapes the relief flat and smears the paint), `paint-roller` (flat stippled
  band), `gloop-pen` (glossy bead), `metallic-paint` (highlights in the paint's colour).
- **Loading and thinner**: `behaviour.wet.load` / `behaviour.thick.load` below 1 make the brush run out along a
  long stroke (dry-brush ends); `thinner` makes paint flatter and more transparent.
- **Light** is a view of the relief, not paint: move it (`set_lighting`) to read the texture
  (a low elevation, 15..30°, shows brushwork best) and pick the final light before exporting.
  `get_relief` reads a layer's relief; `flatten_relief` removes it (and any thin film) but keeps the colour.
- **Glitter**: `glitter: { amount: 0..1, size: 1.5 | 3 | 6 | 10, holographic }` lays mirror flakes in the paint (dab, Mixer Brush, wet, impasto, particle, bristle and vortex marks). Each flake is tilted a little at random and flashes only where its tilt sends the light to the viewer, so a still render shows a few glints and the sparkle moves as `set_view_tilt` or `set_lighting` changes. Fine flakes (1.5 px) read as a shimmer, 6–10 px as separate glints; a dark paint under them makes the flashes stand out. With `iridescence` on the same brush the flakes take the film's colours (`colourshift-flake`). Erasing lowers the flake cover; smudging moves where flakes may appear, not the flakes themselves.
- **Flocked velvet**: `flock: { pile: 0..1, sheen: 0..1, crush: 0..1 }` (`velvet` all-round, `crushed-velvet` long pile turned in patches, `flock-powder` short and fine, `velvet-ink` for lines) lays a pile of fibres in the paint that lies the way each stroke went (dab, Mixer Brush, wet, impasto, particle and bristle marks; not vortex). Face-on it reads deep and matte with a fuzzy grain; tilting the view (`set_view_tilt`) or moving the light (`set_lighting`) sweeps a soft sheen across it, and pile laid in different directions catches the light differently: seen along the pile it is lighter, against it darker. So the stroke direction is part of the design: strokes painted in opposite directions show as light and dark bands that swap as the view tilts the other way, circles make a swirl, and a second coat over the top turns the pile toward its own direction. Longer `pile` gives a wider, softer sheen; `sheen` is its brightness; `crush` turns the direction in smooth patches. Dark and rich colours look most like velvet. Check it at two opposite tilts. The eraser takes the pile away; `flatten_relief` removes it.
- **Puff paint**: `puff: { expansion: 0..1, threshold: 0.05..0.95, foam: 0..1 }` on a thick-paint brush (`puff-paint`, `foamy-puff`, `quick-puff`) lays its unpuffed charge with the paint, a dome across the stroke. Nothing shows until heat: where `paint_heat` (or the heat spreading with `advance_heat`, or a heated surface) passes the paint's `threshold` it puffs once, for good, into a higher, matte, slightly paler bead with a bubbly top (`foam`). Heat just past the threshold puffs it part-way and more heat finishes it; paint laid on an already warm canvas puffs on the next `advance_heat` step. Heat only part of a stroke to puff just that part. The eraser takes unpuffed charge away with the paint; `flatten_relief` removes it. Both heat tools return `puffed` (`layerId`, `bounds`, `pixels`), so check it rather than re-reading the canvas.
- **Encaustic wax**: `encaustic: { melt: 0.05..0.95, flow: 0..1, blend: 0..1 }` on a thick-paint brush (`encaustic-wax` all-round, `wax-glaze` low melt and runny, `beeswax-impasto` high melt that keeps its texture, `wax-stick` for lines) lays impasto relief and marks those pixels as wax. Where `paint_heat` passes the wax's `melt` point it goes molten: its ridges slump and level (`flow`), neighbouring wax colours run into each other (`blend`), and it ends glossier. Molten wax keeps flowing on each `advance_heat` step while it stays past its melt point (more steps, more flow), and sets once the heat falls below it (`clear_heat` sets it at once); heating it again melts it again, since nothing is used up. Wax flows only into other wax, never onto bare paper or ordinary paint, so lay colours side by side and melt them together; a small `radius` melts one spot. Both heat tools return `melted` (`layerId`, `bounds`, `pixels`). The eraser takes wax away with the paint; `flatten_relief` removes it.
- **Structural colour (thin-film iridescence)**: `iridescence: { thickness: 100..1000, pressureToThickness: 0..1, ior: 1.2..2.0 }`
  lays a dielectric thin film (`ThickChannels.film`) over thick or flat paint. Its interference
  colour comes from the optical path difference $2 \cdot n \cdot d \cdot \cos(\theta_t)$ between the surface normal,
  light direction (`set_lighting`) and view vector (`set_view_tilt` / `get_view_tilt`, or device
  gyroscope tilt on iPhone and iPad). Presets: `scarab-lacquer` (thick metallic beetle shell),
  `soap-film` (sheer rainbow wash whose hue follows pen pressure via `pressureToThickness`) and
  `pearl-glaze` (soft nacreous lustre on flat or raised paint).
- **Metallic paper**: `set_paper` `metallic` 0..1 makes the grain sparkle under the light.
