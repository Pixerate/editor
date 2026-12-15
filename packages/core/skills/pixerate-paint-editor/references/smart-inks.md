# Smart inks: UV-fluorescent, thermochromic, photochromic, hydrochromic and glow-in-the-dark

Five smart inks extend a brush with per-layer channels that react to the virtual UV blacklight
(`uvLight`), the room light (`roomLight`), the document's thermal heat field (`heat`) or the water
on the paper.

## UV-fluorescent ink (`fluorescence`)

- **Facet**: `fluorescence: { amount: 0..1, invisible?: boolean }` (or a bare number `0..1` as a
  shorthand for `{ amount }` in brush specs). Presets:
  - Invisible UV ink (`invisible: true`): `uv-marker` (cyan `#22d3ee`).
  - Visible day-glo fluorescent paints (`invisible: false` with subtle daylight self-luminance `light: { amount: 0.3..0.35, spill: { radius: 0 } }` and full UV glow): `fluorescent-acrylic` (thick flat impasto, hot pink), `fluorescent-marker` (lime ink marker), `fluorescent-spray` (scatter mist, orange) and `fluorescent-bristle` (tufted acrylic bristle, cyan).
- **How it paints**: each stroke writes its fluorescent emission (`[r, g, b, alpha * amount]`) into
  the target layer's `doc.fluor[layerId]` surface in layer space.
  - With `invisible: false` (default), the stroke lays normal daylight pigment onto the layer's
    surface **and** stores UV emission, like a fluorescent highlighter that is visible in daylight
    and glows under blacklight.
  - With `invisible: true`, no daylight pigment is written to the layer's surface — the stroke is
    completely invisible under normal light (`uvLight.on: false`) and only appears when the UV
    blacklight is switched on.
- **Virtual UV blacklight** (`set_uv_light`, `get_uv_light`):
  - `on`: switches the blacklight on or off (default `false`).
  - `strength` (`0..2`, default `1`): scales both the direct UV emission on the layer and the
    Linear Dodge (`id::uv`) halo spill around fluorescent strokes.
  - `ambient` (`0..1`, default `0.15`): dims the paper and all normal daylight paint to `ambient`
    when `on` is `true` so fluorescent strokes pop against the darkened room.

## Thermochromic ink (`thermochromic`)

- **Facet**: `thermochromic: { hotColor: '#rrggbb' | null, threshold?: 0.05..0.95 }` (default
  `threshold: 0.5`). Preset: `thermo-ink` (`hotColor: '#ff7a18', threshold: 0.45`, cold `#1e2a78`).
- **How it paints**: each stroke lays its cold colour onto the layer as usual and writes its target
  `hotColor` RGB and `threshold` into `doc.thermo[layerId]` where the stroke's alpha lands.
- **Document heat field** (`paint_heat`, `advance_heat`, `clear_heat`, `get_heat`):
  - Stored on a 1/4-resolution grid across the canvas (`0..1` temperature).
  - `paint_heat` warms (or with `temperature: 0` cools) along `points` with a smooth falloff of
    `radius` document pixels (default `24`). One undo step.
  - `advance_heat` runs `steps` (default `10`) of 5-point Laplacian diffusion + Newtonian cooling
    so warm spots spread outward and gradually cool back to `0`. Not an undo step.
  - `clear_heat` cools the entire canvas to `0` at once (one undo step when warm).
  - At render time, thermochromic pixels smoothly interpolate from their cold colour to `hotColor`
    in a `±0.15` band around `threshold`.
  - **Wet-paint interaction**: any wet paint under hot cells (`temperature >= 0.5`) dries in place
    automatically when `paint_heat` or `advance_heat` warms it.
  - **Puff paint**: thick paint with the `puff` facet puffs into raised matte foam where the heat
    passes its `threshold` (both tools return `puffed`); see [oils.md](oils.md).

## Photochromic ink (`photochromic`)

- **Facet**: `photochromic: { uvColor: '#rrggbb', threshold?: 0.05..0.95 }` (default `threshold: 0.3`).
  Presets: `sun-ink` (pale ink that turns deep violet), `sun-tint` (a soft pale-blue marker that
  deepens to cobalt, `threshold: 0.5`).
- **How it paints**: the stroke lays its paint colour as usual and writes `uvColor` and a code for
  the trigger and threshold into the layer's `doc.chroma[layerId]` where it lands. New paint over it
  covers (erases) the ink; erasers take it away.
- **Trigger**: `set_uv_light`. While it is `on`, the ink shifts toward `uvColor` once `strength`
  (capped at 1) passes `threshold`, in a smooth `±0.12` band, and back when the light goes off.
  `ambient: 1` is sunlight (nothing dims, so you see the shifted colour at full brightness); the
  default ambient is a blacklight room, which dims everything.
- **Best practice**: paint it near the paper colour for marks that appear only in the sun; use a
  higher `threshold` with a weaker `strength` to stage a picture that appears in steps.

## Hydrochromic ink (`hydrochromic`)

- **Facet**: `hydrochromic: { wetColor: '#rrggbb', threshold?: 0.05..0.95 }` (default
  `threshold: 0.3`). Presets: `magic-water-ink` (pale ink that turns bright blue), `rain-reveal` (a
  broad pale marker that blushes crimson).
- **How it paints**: as photochromic ink, into the same `doc.chroma` channel (a brush lays one or the
  other). Laid dry: wet brushes (`behaviour.surface: "wet"`), tools, stickers, scrapers, antimatter
  and portals drop it.
- **Trigger**: the wetness of the paper under each pixel (surface water or damp paper, from any
  layer's wet paint, e.g. the `add-water` tool). It shifts toward `wetColor` where wetness passes
  `threshold` and fades back as the water dries (`dry_paint` dries it at once).
- **Best practice**: paint the picture, let it dry, then `set_brush` `add-water` (the specialty guide
  offers it) and brush water where it should appear.

## The room light and glow-in-the-dark paint (`phosphor`)

- **Room light** (`set_room_light`, `get_room_light`): `level` 1 (lit, default) .. 0 (dark). The
  daylight colour that shows is `level`, times the UV light's `ambient` while it is on. In the dark
  the paper and all paint that gives no light go black; light paint (`light.amount`) keeps its
  brightness, glow-in-the-dark paint glows, and fluorescent ink glows only if the UV light is on.
  The `darkroom` surface is a black board with the room light off.
- **Facet**: `phosphor: { color?: '#rrggbb', amount?: 0..1 }` (defaults `#7dff9a`, 0.8). Presets:
  `glow-paint` (pale paint, green glow), `glow-pen` (fine pen, aqua glow), `faint-glow` (soft wash,
  dim amber glow). Laid dry by dab, Mixer, impasto, particle, bristle and vortex brushes; family `glow`.
- **How it paints**: the stroke lays its daylight colour as usual and writes `[glow RGB, amount]` into
  `doc.phosphor[layerId]`. New paint over it covers it; erasers take it away.
- **Charge** (`advance_glow`): one value for the painting, 0..1, default 1. It charges toward the light
  it sees (room light plus three times the UV strength) and fades toward it in the dark (1/e of its
  excess per 60 s). The glow shows at `charge × (1 − daylight)`, with a soft halo.
- **Best practice**: paint in a lit room, then `set_room_light` `{ level: 0 }`; use `advance_glow` to
  show it fading and `{ level: 1 }` plus a few seconds to recharge. Pale daylight colours (pale green,
  pale blue) read as real glow paint.

## Lifecycle

- The per-layer channels (`fluor`, `thermo`, `chroma` and `phosphor`) follow the layer through `duplicate_layer`,
  `merge_layer_down`, `clear_layer`, `remove_layer`, `extend_canvas` (which also shifts the heat
  field) and symmetry guides, and are saved in paint documents (`fluor`, `thermo`, `chroma`,
  `phosphor`, `heat`, `uvLight`, `roomLight`, `glow`).
- Stroke layers (`type: "strokes"`) refuse fluorescent, thermochromic, photochromic, hydrochromic and glow-in-the-dark brushes; paint them on a
  regular pixel layer.
