---
name: pixerate-paint-from-reference
description: The paint-from-reference workflow in the Pixerate paint editor - turn a photo or picture into a loose, hand-painted interpretation by tracing it in passes with different paints (a wash underlayer, directional body strokes that follow the picture's forms, broken colour, ink accents, light, and a few unusual paints where they mean something). Use when asked to paint a photo, trace a reference, make a painting of an image, recreate a picture in paint, make a demo painting from a picture, or turn a picture into watercolour, oil or mixed media, or when set_tracing_image, trace_image_strokes, paint_strokes or pick_reference_color are available. Load with pixerate-paint-editor, which lists every tool.
metadata:
  kind: workflow
  reference: pixerate-paint-editor
---

# Painting from a reference

A painting from a reference is an interpretation, not a copy: it keeps the picture's big
shapes, values and light, and leaves out most of its detail. It is made in passes from broad to
fine, one layer each, with a paint chosen for what that part of the picture is (sky, water,
stone, foliage, buildings, light), and every stroke runs along the form it describes. The
reference lies under the paint as a tracing image, and strokes take their colours from it,
shifted a little, so the result reads as painted rather than filtered. A painting is a couple
of thousand strokes: trace each zone with `trace_image_strokes` and send its strokes as one
`paint_strokes` call.

This skill is the method. `pixerate-paint-editor` has the full tool reference.

## Goal and quality bar

- The big shapes and the value pattern (where it is dark, where it is light) match the reference
  at a glance; edges, texture and small detail need not.
- One named layer per pass ("Wash", "Sky", "Water", "Rock", "Buildings", "Ink", "Light"), stacked
  bottom to top in painting order, so a pass can be hidden, redone or glazed over.
- Strokes have direction: they run along the forms (water level, stone along its planes, grass
  upward, walls vertical), with pressure tapering at their ends.
- Some paper shows and some colour is broken: not every pixel is covered.
- Where the reference's colours melt into each other (a glossy or rounded form, a gradient, a
  drip, a sky), the painting's do too: the strokes of a form are blended where they meet, not
  left as bands with hard seams. Hard edges are kept for real edges.
- The tracing image is cleared at the end; nothing wet is left unless asked.

## Inputs to confirm

Ask when you cannot tell from the request; say what you assumed when you can.

- **Reference:** a PNG (or the picture the user gave). Fit the canvas to its aspect ratio.
- **Looseness:** loose (default: fewer, larger strokes, a stronger colour shift) or close.
- **Palette:** as the picture (default), warmer, cooler, or a named palette.
- **Unusual paints:** whether to use the host's stranger paints (iridescent, ghost, living,
  light) as accents. Default a few accents where they mean something, never the whole painting.

## Working method

1. **Canvas and paper.** `new_canvas` at the reference's aspect ratio (about 1800 px on the long
   side is plenty), paper `cold-pressed` for watercolour-led work, `canvas` for oils.
   **Check:** `get_canvas_info` size and paper.
2. **Lay the reference under the paint.** `set_tracing_image` with the PNG, `opacity` about 0.15,
   and `sampleColors: true` if strokes sent without a colour should take the picture's.
   **Check:** `get_guides` shows `tracing` with `sampleColors`.
3. **Read the picture.** Look at it (`render_preview` with the tracing image visible, or the
   original) and name its zones as rough polygons in document pixels: sky, water, land, stone,
   foliage, buildings, figures, light sources. Do it by eye: separating zones by colour alone
   fails (a sunset sky reads as red roofs). Narrow a building's polygon to its light or red
   pixels so its strokes stay off the sky around it. For each zone pick a paint and a stroke
   direction from the decision table.
   **Look before you choose.** A paint you haven't used yet, or a choice between a few, is
   settled by eye, not by its description: `preview_brush` each candidate in the colour you
   plan for that zone. It draws a sample stroke on this canvas's paper (set it first, step 1), or
   on another one with `paper` when you are still choosing the paper. It shows a fresh stroke only: what a paint does over time or under a tool (fading,
   cycling, glowing in the dark, melting under heat) is in its `describe_brush` behaviour.
4. **Make the layers, bottom to top.** `add_layer` for each pass in painting order, each with
   `aboveId` set to the one made before it.
   **Check:** `list_layers` (top first) is the reverse of that order.
5. **Wash.** On "Wash", a few broad `watercolor-wash` strokes per large zone along its main
   direction: tip size 100-140, seeds about 120 px apart, peak pressure about 0.55,
   `brush: { behaviour: { wet: { pigment: 0.45 } } }`, colours lightened a quarter. Wet pigment
   builds where strokes overlap, so a wash at the picture's colour and full pressure goes nearly
   black. Then `dry_paint`, so later passes glaze over it instead of mixing in.
   **Check:** `render_preview`: the value pattern is there, soft and light.
6. **Body passes.** For each zone, two calls: `trace_image_strokes` makes the strokes, and
   `paint_strokes` paints them (`strokes` as returned, `layerId` the zone's layer, one `brushId`,
   `brush: { tip: { size } }`). Do not write a tracer of your own. Per zone:
   - `mask: { polygons: [zone] }` (add `color` / `colorTolerance` or `minLightness` /
     `maxLightness` to narrow a polygon to the zone's own pixels);
   - `mode: "flow"` for forms (strokes run along edges), `"fixed-angle"` with `angle` for water,
     a wash or walls (0 level, 90 vertical);
   - `spacing` about the tip size, `length` two to six tips, `step` a third of a tip;
   - `colorTolerance` about 15–20 (lower keeps strokes inside flat areas);
   - `hueJitter` 5–10 and `valueJitter` 0.05–0.1 so the colour is broken, `warm` or `lighten`
     for the zone's treatment (washes about `lighten: 0.4`), `wobble` 0.1–0.2 for a looser hand;
   - a different `seed` per zone, and the same seed to redo a pass identically.
   The strokes carry tapering `pressure` and `t` already. Tip size is a fifth to a tenth of the
   zone's smaller side; small shapes need smaller tips.
   **Check:** `render_preview` after each pass; `count` in the `paint_strokes` result matches the
   trace's `count`, and `truncated: false` (or split the zone, or raise `spacing`).
7. **Blend.** Paint only mixes within a layer, so a form whose colours melt keeps its strokes,
   and their blending, on one layer (a base and detail of the same form share it; a new layer is
   for a new pass over a dry one). After its body pass, blend it where colours meet, along the
   form, in one `paint_strokes` call:
   - `brushId: "blender"`, tip about the body pass's: it mixes the colours under the tip as paint
     does (red into blue goes violet), in short strokes back and forth across each border (one
     way, the next the other way, a tip or two apart);
   - `"smudge"` (dry paint) or `"wet-smudge"` (wet paint) instead to drag paint into a streak or a
     drip, at `brush: { behaviour: { strength: 0.4–0.5 } }`: at full strength it drags one colour
     over the other instead of melting them;
   - the strokes can come from `trace_image_strokes` over the same polygon with a high
     `colorTolerance` (50–70), so they cross the zone's colour borders instead of stopping there
     (blending brushes ignore their colour);
   - or paint the form wet into wet (`gouache`, oils), blending as it goes, and `dry_paint` only
     once it is blended; or a `mixer-brush` with `loadEachStroke: false`, which carries what it
     picks up into the next colour (`get_mixer_brush`);
   - a soft seam can also take a glaze: a few low-opacity strokes of the colour between.
   Leave real edges alone (a silhouette against the sky, the rim of a hard shape).
   **Check:** `render_preview`: neighbouring colours of a form shade into each other; the form
   still has its value pattern.
8. **Accents.** Accents are short marks on the picture's own brightest or darkest parts, never
   long strokes across it.
   - Ink contours only where an edge matters (rooflines, the horizon, rock crests, eye sockets):
     `trace_image_strokes` with `mode: "contours"`, `color` the ink and a polygon around the edge,
     then paint every other outline (outlines alone read as tracing, not painting). A dark contour
     pass after blending brings back a form the blend softened.
   - Highlights and light: find them from the image, not by guessing coordinates. Trace with
     `mask: { polygons: [zone], minLightness: 75 }` (or `maxLightness` for darks), `mode: "flow"`,
     `length` one to three tips, `colorTolerance` at its default. Then `glow-wash` rings,
     a short `light-ribbon` beam or a few `twinkle-sparks` on a "Light" layer.
   - Glow-in-the-dark paint is the phosphor brushes (`glow-paint`, `glow-pen`, `faint-glow`,
     variety `glow-in-the-dark`): pale in daylight, glowing in its own colour in a dark room. Light
     paints (`neon-marker`, `neon-strand`, `light-ribbon`, `glow-gel`, `glow-wash`) shine in any
     light and are not glow-in-the-dark. To show the glow, `set_room_light` level 0 at the end
     (`advance_glow` lets it fade; light recharges it).
   - Unusual paints where their behaviour means something (decision table); step living paint
     deliberately (`grow_cultures`).
   **Check:** `render_preview` beside the reference; no accent stroke runs across most of the
   canvas, and none sits where the reference has nothing like it.
9. **Finish.** `clear_tracing_image`, `dry_paint` if anything is still wet, `render_preview` the
   whole painting beside the reference: the subject still reads (if a late pass blurred it, undo
   that pass rather than painting over it); `export_image` when asked.

## Decision table

| Zone | Paint | Strokes |
| --- | --- | --- |
| Sky, gradients | `watercolor-wash`, then `bristle-flat` for clouds | level, long |
| Cloud edges, mist | `ghost-gouache`, on its own layer | along the cloud; it smears what it crosses as it fades |
| Still or open water | `bristle-round` | level, short, broken |
| Glints on water, a sunset band | `pearl-glaze`, `chameleon-blue-gold`, at low opacity | short level flicks |
| Rock, cliff | `impasto-brush` | along the rock's planes, short |
| Grass, scrub | `dry-brush` | upward flicks, pressure fading out |
| Moss, lichen, growth | `mycelial-ink` or `foxfire`, then `grow_cultures` | a few seeds only |
| Walls, towers | `dirty-round` (opaque, dry), colour lightened a third | vertical, small |
| Roofs, warm solid colour | `wax-glaze` or `gouache` | along the roof |
| Rust, weathered metal | `rust-bloom` | dabs |
| Lamps, sun, lit windows | `glow-wash`, `light-ribbon`, `twinkle-sparks`, on a "Light" layer | rings, short beams |
| Glow-in-the-dark marks | `glow-paint`, `glow-pen`, `faint-glow`, then `set_room_light` 0 to show it | short, on the brightest parts |
| Smoke | `smoke-ribbon` | slow, curving |
| Glossy, rounded or melting forms | body paint, then `blender` on the same layer (`smudge` / `wet-smudge` at strength about 0.45 for streaks and drips) | back and forth across the colour borders, along the form |

## Recipes

**A watercolour of a photo.** `new_canvas` (cold-pressed), `set_tracing_image` (`sampleColors`),
layers Wash, Body, Ink, Light; one `paint_strokes` wash, `dry_paint`, one `paint_strokes` per
zone with `watercolor-round` and `watercolor-detail`, broken `ink-pen` contours,
`clear_tracing_image`.

**An oil sketch of a landscape.** Paper `canvas`; a thin toned wash, then `bristle-flat` for the
sky, `bristle-round` for water, `impasto-brush` for land and stone, one `paint_strokes` call
each; highlights last with small `impasto-brush` strokes.

## Pitfalls

- **Copying instead of painting.** Strokes that cover every pixel at the picture's exact colour
  look like a filter. Keep the grid loose, shift each colour a little, and leave paper.
- **Strokes across forms.** Following the gradient instead of the edge paints stripes across a
  cliff. Strokes run along edges, perpendicular to the brightness gradient (`trace_image_strokes`
  `flow` does this; where a zone has no clear direction, strokes keep `angle`).
- **Layers out of order.** A wash made last sits over everything painted before it. Make every
  layer first, with `aboveId`.
- **Bands with hard seams.** A form painted as zone after zone of solid strokes, its base and
  detail on separate layers, never blends: each stroke stops at its colour border, and a smudge
  or dirty brush on one layer can't reach paint on another. Keep a form on one layer and give it
  a blending pass (step 7). A smudge at full strength drags one colour over the next instead of
  melting them: blend with `blender`, or lower the smudge's strength and work both ways.
- **Wet passes bleeding.** A body pass over an undried wash mixes into it: `dry_paint` between.
  Wet body paints (`gouache`, oils) bleed together on small shapes; hard-edged shapes such as
  buildings want a dry, opaque paint.
- **Strokes outside the picture.** The tracing image is fitted inside the canvas keeping its
  aspect ratio, so on a canvas of another shape it leaves margins, and a hand-made stroke
  starting there (or exactly on the far edge) takes the editor colour instead of the picture's.
  `trace_image_strokes` never seeds there and gives every stroke a `color`; for strokes of your
  own, make the canvas the picture's shape or give them a `color`.
- **A pass cut short.** A zone traced at a small `spacing` can pass 2000 strokes; the result
  says `truncated: true`. Split the zone or raise `spacing` rather than painting half of it.
- **Shaded colours.** Sampling a white wall on its shadow side paints it blue-grey. Lighten
  light subjects, or take their colour from the lit side with `pick_reference_color`.
- **Ghost and light share a channel.** Ghost paint is refused on a layer that holds light paint;
  give it its own layer. Ghost paint fades in seconds: use it to soften, not to make shapes.
- **A reference layer over the paint.** An image placed as a layer (`place_image`) lands above
  the active layer and hides the painting. Prefer `set_tracing_image`; if the reference is already
  a layer, `move_layer` it to the bottom (`index: 0`) at low opacity, and trace it by `layerId`
  while it is still visible.
- **Canvas-spanning accents.** `fixed-angle` with a long `length`, a high `colorTolerance` and a
  tall, thin polygon gives bars from edge to edge: the colour stop never fires, so nothing ends
  the stroke. For highlights, drips and glows keep `length` short and `colorTolerance` at its
  default, and narrow the mask with `minLightness` instead of drawing a strip by hand.
- **Light paint for glow-in-the-dark.** The "glow" family holds both. Glow-in-the-dark is the
  phosphor brushes (variety `glow-in-the-dark`); neon, ribbons and gels are light paint.
- **A blend last.** Blending after the detail and accents smears them. Blend each form right
  after its body pass (step 7), and finish with contours and accents.
- **Choosing paints by name.** "Pearl", "ghost" or "crayon" say little about how a paint lands
  on this paper. `preview_brush` the candidates in the zone's colour before the pass, not after.
- **Never looking back.** Repeating a pass without a preview repeats its mistake. `render_preview`
  after every pass and compare it with the reference before the next.
- **One stroke per call.** Hundreds of `paint_stroke` calls are slow and fill the undo history;
  `paint_strokes` takes a whole pass (up to 2000 strokes) as one call and one undo step.

## Tools used

- `new_canvas`, `get_canvas_info`: the canvas at the reference's shape, and checking it.
- `set_tracing_image`, `get_guides`, `clear_tracing_image`: the reference under the paint.
- `add_reference_image`, `pick_reference_color`: a floating reference and exact colours from it.
- `add_layer`, `list_layers`: one layer per pass, in order.
- `trace_image_strokes`: each zone's strokes (flow, fixed-angle or contours) from the reference.
- `paint_strokes`: each pass in one call; `paint_stroke` for a single mark.
- `dry_paint`, `grow_cultures`: setting washes before glazing, stepping living paint.
- `set_room_light`, `advance_glow`: showing glow-in-the-dark paint in the dark.
- `get_mixer_brush`: what a Mixer Brush carries, when blending with one (the `blender`,
  `smudge`, `wet-smudge` and `mixer-brush` brushes blend a form's colours).
- `render_preview`, `export_image`: checking each pass, and output.

From the brush library (`pixerate-brushes`): `list_brush_presets`, `describe_brush` and
`preview_brush` find paints, say what they do, and show how each looks in your colour on this
paper before you use it.
