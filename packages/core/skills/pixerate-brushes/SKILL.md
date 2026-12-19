---
name: pixerate-brushes
description: How to find, describe, create, change, check and share brushes in the Pixerate brush library through list_brush_presets, describe_brush, create_brush, update_brush, duplicate_brush, remove_brush, check_brush, export_brushes, import_brushes, import_brush_pack, preview_brush, add_brush_source and list_brush_sources - brushes made of facets (kind, medium and variety or tool, tip, marks, dynamics, behaviour, light, motion, colour), image tips and tip grain made from image sources, the built-in presets, and the host profiles that say what the paint editor, image editor, canvas and vector strokes can render. Use when asked to make, design, tweak, save, copy, delete, export, import or check a brush, make a brush from an image (a scanned mark, a leaf, a texture), give a brush grain, bring in a Photoshop .abr or Procreate .brush / .brushset pack, find a brush for a medium (pencil, ink, watercolour, oil, airbrush, highlighter), or make a brush work in another editor.
---

# Brushes

A brush is made of **facets** that say what it is and how it behaves, not which engine draws it.
Only `id`, `name`, `kind` and `tip.shape` are required; every other field takes the default of
the engine the facets pick, so a brush stores only what makes it what it is. The library holds the
built-in presets (read-only) and the user's brushes, shared by every editor that paints.

| Facet (field) | What it holds |
| --- | --- |
| Kind | `mark` lays a material; `tool` works on paint already down. |
| Medium and variety | Marks: what it lays (`paint`, `ink`, `dry`, `spray`) and what kind (`oil`, `acrylic`, `watercolor`, `gouache`, `pencil`, `charcoal`, `airbrush`, `marker`, `highlighter`…). Descriptive, for finding brushes; a wet brush whose variety is `watercolor`, `gouache` or `oil` paints that medium. |
| Family | Marks: what the paint does, for grouping a library by behaviour rather than medium: `dry`, `ink`, `wet`, `thick`, `metallic`, `spray`, `glow`, `iridescent`, `strands` (hair, fur, curls, ribbons), `stickers`, `living` (grows or mutates), `ethereal` (ghost, invisible), `volatile` (antimatter, vortices, ripples), `reactive` (heat, magnets). Derived from the other facets when not set; set it only when a brush belongs somewhere its facets don't say. Tools have none. |
| Tool | Tools: `eraser`, `blender`, `smudge`, `knife` (the palette knife: scrapes and spreads thick paint already down, carrying none; `behaviour.thick` `drag` and `gloss`), and on wet paint `water`, `dryer`, `blow`, `blot`, `wet-blend`, `wet-drag`. |
| Tip | `shape` (`round`, `flat`, `chisel` are ellipses set by `roundness` and `angle`; `bristle` has a tuft; `stamp` takes the shape of `stamps`: an editor stamp `editor:star`, any sticker ref from `find_stickers`, or an image source `source:<id>` from `list_brush_sources`), size in px, hardness (an image tip fades towards its edges below 1), spacing, opacity, flow, blend mode, and `grain`: texture inside each dab (`source`: a pattern such as `rough`, `canvas`, `sanded`, or `source:<id>`; `mode` `texturised` stays put on the canvas, `moving` rolls with the tip; `scale`, `depth`, `contrast`, `invert`). |
| Marks | `continuous` dabs (default; on a stamp tip every dab is the first stamp's shape, in the paint colour), `scatter` (a spray: droplets across the tip, `density`, `size`), `particles` (strands, springs, ribbons, sparks; textured dots from the stamps), `vortex` (pulls in and winds surrounding paint around the drawn point, open stroke or closed loop: `reach`, `turns`, `pull`, `direction`, `ink`, `duration`; presets `vortex`, `ink-vortex`, `whirlpool`, `wet-vortex`), `ripple` (radiates damped concentric water ripples outward across every unlocked pixel layer at and below the active layer without laying pigment: `reach`, `amplitude`, `wavelength`, `damping`, `sheen`, `duration`; presets `water-ripple`, `shockwave-ripple`), `objects` (each mark an editable sticker, in its own colours; for animated stickers `frameMode` `perform`, the default, plays the frames by stroke time, `random` picks a seeded frame per mark), `antimatter` (reactive blasts that invert, scorch and annihilate paint across every visible layer in the paint editor; presets `antimatter`, `antimatter-flare`, `antimatter-charge`) or `scraper` (carves through the top visible layers to reveal what is underneath, `depth` 0..1 layers per pass and `sharpness` 0..1; preset `paint-scraper`) or `portal` (paint editor only: the stroke lays no paint but makes a portal, its path plus the tip width; with two or more, a stroke into one also paints out of the others, see `list_portals`; preset `portal-paint`). |
| Dynamics | Pen feel: pressure to size and opacity, smoothing, tilt, velocity, jitter (`sizeJitter`, `angleJitter` for rotation, `opacityJitter`, `scatter`), rotation, `count` (dabs per spacing step, each jittered) and `flip` (mirror dabs at random: `x`, `y`, `xy`). |
| Behaviour | `surface` `dry`, `wet` (`wet` settings) or `thick` (`thick` impasto settings: `applicator` `brush` / `tube` / `knife` / `roller` / `gloop` / `trowel` / `prism`, `sculpt` 0..1 for sculptural cast shadows, cavity AO creases and wet clear-coat gloss as on `heavy-impasto`, `heavy-trowel`, `heavy-mound`, and `reflection` 0..1 for liquid-metal environment mirror presets `liquid-metal`, `liquid-gold`, `liquid-chrome`, and `refraction` 0..1 with the `prism` applicator for optical crystal dispersion presets `prism-paint`, `crystal-lens`); paper `grain`; `exchange` (pick-up and mix; a `reservoir` makes a Mixer Brush); tool `strength`. |
| Light | Light the brush gives off (`amount`), plus suggested layer `spill` and `glow`. |
| Fluorescence | UV-fluorescent ink and day-glo paint (`amount` 0..1, `invisible` true for invisible ink that only appears under the paint editor's UV blacklight; `uv-marker` for invisible UV ink, `fluorescent-acrylic`, `fluorescent-marker`, `fluorescent-spray` and `fluorescent-bristle` for visible day-glo paints that glow under UV). |
| Thermochromic | Heat-reactive ink (`hotColor` `#rrggbb`, `threshold` 0.05..0.95) that shifts colour where the paint editor's heat brush warms the canvas (preset `thermo-ink`). |
| Iridescence | Structural thin-film interference (`thickness` 100..1000 nm, `pressureToThickness` 0..1, `ior` 1.2..2.0, `contour` 0..1 for swirling domain-warped oil-slick rings and edge meniscus, `settle` 0..10 s for post-stroke flowing settle animation) whose hue shifts across the film and with light and view tilt (`scarab-lacquer`, `soap-film`, `oil-slick`, `pearl-glaze`). Colourshift by colour: in the paint editor, `solve_colourshift` turns a face-on and a grazing colour into `thickness` and `ior` (set `pressureToThickness` 0 and a dark `colour.default`); presets `chameleon-magenta-green`, `chameleon-copper-teal`, `chameleon-blue-gold`. |
| Glitter | Mirror flakes in the paint that sparkle as the light or view tilt moves (`amount` 0..1 flake cover, `size` 1.5 / 3 / 6 / 10 px, `holographic` for rainbow flakes; presets `fine-glitter`, `gold-glitter`, `holographic-glitter`). With `iridescence` the flakes take the film's colours (`colourshift-flake`). Shares the film channel, so hosts that lay no film (image, canvas, vector) refuse it; not on tools, object or antimatter marks. Family `metallic` (`iridescent` with a film). |
| Flocked velvet | A fuzzy, matte pile laid the way each stroke went, whose sheen shifts as the light or view tilt moves; opposite strokes read light and dark (`pile` 0..1 length, default 0.5; `sheen` 0..1 brightness, default 0.6; `crush` 0..1 direction varying in patches, default 0). Presets `velvet`, `crushed-velvet`, `flock-powder`, `velvet-ink`. Lies in the film channel like glitter: dab, Mixer Brush, wet, thick, particle and bristle marks (not vortex or ripple), on hosts with iridescence. |
| Encaustic wax | Thick paint that melts where the canvas heat passes its `melt` point (0.05..0.95, default 0.4), levels its relief and runs out of its stroke onto the paper or paint around it while molten (`flow` 0..1, default 0.6: how fast it levels and how far it runs before it is too thin to go on; on a tilted canvas it gathers into opaque drips that run downhill while the canvas stays hot), blends with neighbouring wax (`blend` 0..1, default 0.5), and sets as it cools; reheating melts it again. Presets `encaustic-wax`, `wax-glaze`, `beeswax-impasto`, `wax-stick`. Thick paint only (`behaviour.surface` "thick"); paint editor only. Family `reactive`. |
| Puff paint | Thick paint that swells into a raised bead where the canvas heat passes its `threshold` (`expansion` 0..1 height, `threshold` 0.05..0.95 temperature, `foam` 0..1 cellular pores or clustering, `style` `'porous'` default matte foam or `'marshmallow'` smooth billowing satin domes with warm subsurface-scattered creases, `instant` true to auto-puff on stroke completion without needing heat; porous presets `puff-paint`, `foamy-puff`, `quick-puff`, `cloud-puff`, `sponge-puff`; marshmallow presets `marshmallow-puff`, `expanding-foam`). With `instant` off, strokes lay it flat and `paint_heat` / `advance_heat` puff it once, for good. Thick paint only (`behaviour.surface` `thick`; dropped elsewhere, with a problem); paint editor only, since the heat field lives there, so other hosts refuse it. Family `reactive`. |
| Photochromic | Ink that shifts toward `uvColor` under the paint editor's UV light or sunlight (`set_uv_light`) once its strength passes `threshold` (0.05..0.95, default 0.3), and back in the shade; presets `sun-ink`, `sun-tint`. Paint it near the paper colour for marks that appear in the sun. Dab, Mixer, impasto, particle, bristle and vortex brushes; paint editor only. Family `reactive`. |
| Hydrochromic | Ink that shifts toward `wetColor` where the paper under it is wet (any wet paint or `add-water`) past `threshold` (0.05..0.95, default 0.3), and back as it dries; presets `magic-water-ink`, `rain-reveal`. Laid dry, so not on wet brushes; one chromic ink per brush (with both, photochromic is kept). Paint editor only. Family `reactive`. |
| Marbling | On a marbling bath (`start_marbling`), the stroke drops ink of its colour (`action` drop: tip-sized drops `spacing`/16 tip sizes apart) or drags the floating ink like a stylus or comb (`action` drag: `tines` teeth `spacing` apart, reach half the tip, `strength`); it lays no paint of its own. Presets `ink-drop`, `marbling-stylus`, `marbling-comb`, `wide-comb`. Dab brushes; paint editor only. Family `ink`. |
| Phosphor | Glow-in-the-dark paint: charges in the light and glows `color` (default #7dff9a) in the dark at `amount` (0..1, default 0.8), fading as time passes; presets `glow-paint`, `glow-pen`, `faint-glow`. Shown with the paint editor's room light off (`set_room_light`, the `darkroom` surface). Dab, Mixer, impasto, particle, bristle and vortex brushes; paint editor only. Family `glow`. |
| Ghost | On wet paint (`behaviour.surface: "wet"`): `linger` (0.5..60 s before the brush's own colour fades away) and `smear` (0..1, how much it lifts and drags the paint it crosses). Presets `ghost-wash`, `ghost-gouache`, `ghost-oil` and `invisible-ink`. |
| Ferro | Liquid magnetic ferrofluid (`amount` 0..1, capillary `wavelength` 4..64 px, `threshold` 0..1; presets `ferrofluid`, `ferro-ink`). |
| Culture | Biopaint spores (`species: 'mycelium'`, `reach` 1..100 tip diameters, `branching` 0..1, `wander` 0..1, `appetite` 0..1, `digest` 0..1, `fuse` 0..1, `thickness` 0.02..0.5, `glow` 0..1; presets `mycelial-ink`, `rot`, `foxfire`). |
| Echo | The stroke repeats itself as time passes (paint editor: `advance_echoes`): `count` 1..8 echoes, `delay` 0.1..10 simulated seconds apart, each `decay` 0..0.9 smaller and fainter, moved by `dx`, `dy` (px, -500..500), turned by `rotate` (degrees, -90..90) and grown by `scale` (0.5..1.5) about the stroke centre, once more per echo. Mark brushes on dab, mixer, impasto, particle and bristle engines with continuous, scatter or particle marks; not wet paint or tools. Presets `echo-ink`, `afterimage`. |
| Gravity | The stroke lays a well that pulls wet paint on its layer toward its path (`sign: 'repel'` pushes it away): `mass` 0..1 (times pen pressure), `reach` 1..40 tip radii, `override` 0..1 of the canvas tilt cancelled within reach. A clear tip (`tip.opacity` 0) lays only the well. Continuous marks on dab, mixer, impasto, bristle and wet paint; not tools. Paint editor: `list_gravity_wells`. Presets `gravity-well`, `antigravity-well`, `heavy-wash`. |
| Undead | Erased or painted over, the stroke seeps back (paint editor: `list_undead`, `advance_undead`, `seal_undead`): `rise` 0.5..60 simulated seconds after it is disturbed, each return fainter by `fade` 0..0.9, up to `lives` 1..9 times. `chaos` 0..1 (default 0.5) sets how unevenly it comes back: 0 is an exact copy; higher creeps back from a few seed points along the path in fragments that wander off the line, with thin tendrils, different every return (`grave-ink` 0.7, ragged; `revenant` 0.3, close to its shape). Lower `chaos` when the return must keep a crisp outline (lettering, a precise edge). Mark brushes on dab, mixer, impasto, particle and bristle engines with continuous, scatter or particle marks; not wet paint or tools. Presets `grave-ink`, `revenant`. |
| Shy | A later stroke that comes within `reach` 4..120 px of the stroke's edge makes the part of it nearest that stroke bend away, up to `speed` 1..40 px (the nearer, the further), fading to nothing `falloff` 8..400 px (default 48) along the stroke so far parts stay put, in that stroke's undo step (paint editor: `paint_stroke` returns `shyMoves`; `list_shy`, `calm_shy`). `afraid`: `cursor` (the pen path of any stroke, any layer), `paint` (a mark stroke's paint on its layer) or `both`; `recover` 0..1 creeps it back home each time a stroke leaves it alone; the canvas edge holds it. Dab, mixer, particle and bristle mark brushes with continuous, scatter or particle marks; not wet or thick paint or tools. Family living. Presets `wallflower`, `skittish`. |
| Weathering | The paint goes where the surface under it lets it, as model washes, dry-brushing and rust do, read from the layer's thick paint before the stroke: `recess` 0..1 (default 1) keeps it to hollows, `ridge` 0..1 to raised edges, `metal` 0..1 to metallic paint; each pixel keeps the product of (1 − w + w·share). On a flat, non-metallic layer recess, ridge and metal paint has nowhere to go: lay thick paint (or metallic paint) first, and read `weathering.kept` from `paint_stroke`. Mark brushes on dab, mixer, particle and bristle engines on pixel layers; not wet or thick paint, tools or stroke layers. Presets `grime-wash`, `dry-brush-edge`, `rust-bloom`. |
| Elastic | The stroke stays springy after the pen lifts: a chain along its path pulls toward straight between its pins by `tension` 0.05..1 and settles by `damping` 0.01..1 (low rings for a long time); `pins` `ends` (default), `start` (the end swings free) or `none`. It must be painted on a stroke layer (paint editor: `add_layer` type strokes; then `list_elastic`, `pluck_elastic`, `advance_elastic`, `cure_elastic`). Mark brushes on dab, mixer, particle and bristle engines with continuous, scatter or particle marks; not wet or thick paint or tools. Family living. Presets `rubber-band`, `slack-line`. |
| Infection | The stroke starts an outbreak that spreads from its path through paint already on its layer as the infection clock runs (paint editor: `list_infections`, `advance_infection`, `cure_infection`), shifting what it reaches toward the stroke's colour by `strength` 0..1: `rate` 1..60 px a simulated second, up to `reach` 8..1000 px; `jump` 0..12 px is how far it reaches over bare canvas, so it crosses gaps up to twice that; `chaos` 0..1 (default 0.5) is how unevenly it grows: 0 a smooth front that recolours caught strokes evenly, higher fingers that run ahead at `rate`, branches and pockets caught later (mottled for a while, then the same paint caught as with 0; seeded by the stroke). Mark brushes on dab, mixer, impasto, particle and bristle engines with continuous, scatter or particle marks; not wet paint or tools. Family living. Presets `contagion` (chaos 0.5), `blight` (wilder, 0.8). |
| Time | An eraser (`kind: 'tool'`, `tool: 'eraser'`) with `time` brings the layer back to how it was `depth` 1..50 undo steps ago (default 5) where it passes, instead of taking paint away; with `pressure` (default on) a light touch goes back fewer steps. It reaches only as far as the undo history (paint editor: `paint_stroke` returns `time` with `depth`, `reached` and `before`). Pixel layers without wet paint only. Presets `time-eraser`, `rewind`. |
| Motion | Animation after painting (live effect paint, particle `waveSpeed`, and post-stroke gradient colour cycling `cycleDuration` 0..10 s / `cycleTurns` 0.25..20 that rapidly spins a gradient stroke before easing smoothly back to the painted gradient; preset `prism-sweep`). |
| Live patterns | `livePatterns`: Gray-Scott reaction-diffusion patterns (`pattern`: `spots`, `stripes`, `coral`, `maze`, `worms`, `feed`, `kill`, `scale`, `contrast`, `secondColor`, `relief`) that grow in wet paint (`behaviour.surface: 'wet'`) and freeze when it dries. Built-in presets: `turing-wash`, `coral-ink`. |
| Colour | A `default` colour, a `palette` of up to 16, `own` (always its own colour). Each is a hex or `rgba()` colour, a light / dark pair `{ light, dark }`, a gradient or effect paint. A gradient default is always painted; a solid or light / dark default becomes the editor's colour when the brush is chosen (unless the user locked theirs), resolved for the colour scheme. Canvas strokes and vector brushstrokes take it too, when they are given no colour. Canvas and vector have the same lock (`canvas.setColorLocked`, `vector.setColorLocked`), and a canvas colour taken from a light / dark default follows the scheme like the paint editor's; vector strokes already made keep theirs. |

How media map to facets: a **pencil** or **charcoal** is `dry` with high `grain` and tilt;
**ink** is a hard round tip with pressure to size (a pen thins with velocity); **watercolour**
and **wet oil** are `paint` on `surface: 'wet'`; **impasto** is `surface: 'thick'`; an
**airbrush** is `spray`, soft and low flow; a **spray can** is `spray` with `marks` scatter; a
**ballpoint**, **gel pen** or **fineliner** is `ink` with a small hard tip (a fineliner without
pressure to size); **crayon** and **chalk** are `dry` with high `grain`; a **highlighter** is
`ink` / `highlighter`, a multiply chisel tip with a little light, `spill` radius 0, fluorescent
yellow by default; a **stamp brush** is a `stamp` tip with continuous marks; **particle** and
**sticker** brushes are `marks` particles or objects on a `stamp` tip. **Hair** and **fur** are `marks` particles (`hair-strands`, `flow-fur`), not a bristle tip, which streaks one band of paint. An **image brush** (a
scanned charcoal mark, a leaf, a dry-brush texture) is a `stamp` tip whose stamp is an image
source, usually with `tip.grain`, `angleJitter`, `flip` and a little `scatter` so repeats don't
show.

**Image sources** are the images tips and grain are made from, kept in the library with their
bytes (a grey mask, at most 512 px) and their licence. `add_brush_source` makes one from a PNG:
the marks are read from its transparency, its dark parts (a scan on paper) or its light parts
(white on black). Library files (`export_brushes`) and saved paintings carry the sources their
brushes name, so they paint and replay the same anywhere.

## Host profiles

Each host renders a part of this. `check_brush` says what a host refuses (errors) and what it
paints without (warnings), each with a fix; lists and writes use the current host.

| Host | Renders |
| --- | --- |
| Paint editor (`paint`) | Everything, image tips and tip grain included. |
| Image editor (`image`) | Dry dabs on round, flat and chisel tips, the Mixer Brush and the eraser; no wet or thick surface, particles, objects, stamp or image tips, light or motion; it paints without paper grain (`behaviour.grain`), tip grain and `count`, so texture there comes from jitter and scatter. Pick one with `set_brush_preset`. |
| Canvas (`canvas`) | Dry dab brushes along a path (no tools, wet, thick, particles, objects, stamp or image tips, or light); velocity, tip grain and `count` are ignored. Draw with one as `canvas.drawFreehand` `brush`. |
| Vector strokes (`vector`) | As canvas, plus wet paint (watercolour, gouache, wet oils: simulated in the stroke's own area, then dried), the Mixer Brush, and the smudge and blender tools (acting on the shapes beneath the stroke); light brushes paint as plain colour. The wet tools (water, hair dryer, blow, wet blend, wet drag, blot), thick paint, particles, objects and erasers are refused. Draw with one as `vector.addBrushstroke` `brushId`. |

Every host lists the presets its profile admits and the library's saved brushes it admits, and
each registers these tools with its own profile, so `list_brush_presets` shows that host's brushes.
People edit brushes in every host with the same brush editor, scoped the same way: it shows only
the controls the host uses (no velocity on canvas, no grain in the image editor), and what the
brush has for other hosts is kept on save. The tools follow the same rule (see Pitfalls).
A saved brush used in canvas or vector strokes is copied into the stroke, so the document renders
where the library is not; changing the brush in the library later doesn't change strokes already
drawn.

## Working method

1. **Find the nearest brush.** `list_brush_presets` with `medium`, `family`, `variety`, `kind` or `text`.
   It lists only what this host can render (`all: true` lists the rest with `renderable`).
2. **Read it.** `describe_brush` for the full spec, the engine it resolves to and its check.
3. **Make a brush.** `create_brush` with a new `id`, a `name`, `basedOn` the nearest preset and
   only the facets that change (objects merge; lists replace). Read `problems` (values clamped or
   dropped) and `warnings`. A brush the host can't render is refused and nothing is saved. Its
   `family` follows its facets: when they change what the paint does (metallic on a thick base,
   light on a pen, live patterns on watercolour), the base's family is dropped and derived again,
   so there is no need to pass `family` unless the brush belongs somewhere its facets don't say.
4. **Look at it.** `preview_brush` when the host has a renderer; otherwise paint a test stroke
   in the editor (`set_brush` with the new id, then `paint_stroke`).
5. **Tune it.** `update_brush` with the facets to change, or `unset` to drop whole facets. It
   returns the leaf paths `changed`. Built-in presets can't be changed: `duplicate_brush` first.
6. **From an image.** `add_brush_source` with the PNG (`channel` when `auto` picks the wrong
   part; keep the `licence` it came with), then `create_brush` with `tip: { shape: "stamp",
   stamps: ["source:<id>"] }` for an image tip, or `tip.grain.source` for grain.
   `list_brush_sources` lists them and which brushes use each.
7. **Bring in a pack.** `import_brush_pack` with the file (base64), its `fileName` and the
   `licence` it came with. Read `brushes` (with `renderable` for this host), `unsupported` (what
   was not mapped) and `licence`, then `preview_brush` a few and tune them with `update_brush`.
8. **Share it.** `export_brushes` writes a library file; `import_brushes` adds one (version 1
   files of the paint editor's older brushes are migrated). `check_brush` with `host` before
   handing a brush to another editor.
9. **House style.** When the host has one (`get_style` with `domain: "brushes"`), run
   `check_brush_style` on the user's saved brushes, or with `ids` on the brushes you are about to
   paint with. Fix a saved brush's colours or medium with `update_brush`; re-add an image source
   with its `licence` (`add_brush_source`); built-ins outside the house set are simply not used.

## Best practices

- Start from the nearest preset and change two or three facets; a brush from nothing gets
  engine defaults that rarely suit a medium.
- Test on the paper and colour the brush will be used on: grain response and glazes look
  different on smooth and rough paper.
- Give light brushes dark paper, and give highlighters a `light.spill` radius of 0 so the
  glow stays on the stroke.
- Keep `variety` truthful (it is how people find the brush) and add `tags` for the job
  (`lettering`, `foliage`).
- Give a brush a `colour.default` only when the medium has a typical colour (blue ballpoint,
  yellow highlighter): choosing the brush sets it as the user's colour. Use a light / dark pair
  when the right colour depends on the background (white chalk on a dark board, graphite on
  paper), and a `palette` for the other usual colours. Dark inks need a pair too (navy / light
  blue, near-black / near-white): a single dark default vanishes in a dark-scheme editor. Check
  each side against the background it is for (3:1 at least). `colour.own` only for brushes that
  must always paint their own (a rainbow marker).
- Previews and thumbnails pick their own colour against what they are drawn on (the brush's
  default when it reads there, else a colour for the medium). Don't give a brush a default just
  to make its preview visible: choosing the brush makes that default the user's colour.
- Stamp tips paint the sticker's shape in the paint colour; to keep a sticker's own colours, use
  `marks` objects instead.
- Image tips: crop the image to the mark and give it a transparent or plain background, so the
  dab is the mark and not its box. Spacing 0.2–0.4 for a continuous mark, above 1 for separate
  prints; add `angleJitter`, `flip` and `scatter` so the same image doesn't repeat visibly.
- Grain: `texturised` grain (default) is a texture the stroke reveals, like paper; `moving` grain
  belongs to the tip and rolls with it (a sponge, a roller). Depth 0.4–0.7 reads as texture;
  1 leaves only the peaks. Use `tip.grain` for the tool's texture and `behaviour.grain` for the
  paper's.

## Pitfalls

- **A facet the host refuses.** `create_brush` refuses it, and `update_brush` refuses a change
  that adds it, with the facet and fix; `check_brush` returns `degraded`, the brush with those
  facets stripped, to start from.
- **Tuning a brush in a host that can't paint all of it.** `update_brush` keeps what the brush
  already has for other hosts (a paint brush's light, changed from canvas) and lists it in
  `kept`; it is not stripped. To make a copy for this host only, `create_brush` from
  `check_brush`'s `degraded` brush instead.
- **Ids.** Built-in ids can't be reused or changed; a taken id is refused (update it instead).
- **Stamps.** Any marks take any sticker ref from `find_stickers`, or an editor stamp
  (`editor:star`…). A ref the host's sticker library can't load is refused with the closest
  refs. Only the paint editor renders stamp tips and scatter marks; canvas, vector and the image
  editor refuse them (`check_brush` says so).
- **Image sources.** A `source:<id>` the library doesn't have is refused, with the closest ids;
  add it first. Replacing a source's image (`overwrite`) changes every brush that names it, but
  not strokes already painted. Objects marks take stickers only, so an image source there is
  dropped (`problems` says so). Brush packs are often licensed for personal use only: keep the
  `licence` text with the source.
- **Brush packs.** Only the tips (and Procreate grain) are imported: dynamics, pencil curves,
  patterns, dual brushes and wet settings are listed in `unsupported`, so imported brushes paint
  with default feel; tune them. Imported image tips are stamp tips, so canvas, vector and the image
  editor can't paint them (`renderable` false). Packs are often for personal use only: pass and
  keep their `licence`; never redistribute a library file of imported brushes without checking it.
- **Out-of-range values** are refused by the schema (`tip.size` is 1..2500 px); a stored brush
  is clamped on import and reported in `problems`.
- **The paint editor paints from this library.** Its `set_brush` picks a brush by id here and
  lays facets over it without saving; `create_brush` / `update_brush` store one. A paint host
  registers these tools with its own preview (`createPaintBrushLibraryToolProvider`), so the
  paint editor has no list, save, export, import or thumbnail tools of its own.

## Workflow skills

- `pixerate-brushes-design`: from a description ("a soft pink highlighter", "chalk for the
  canvas") to a saved, checked brush.

## Tool reference

| Tool | Use |
| --- | --- |
| `check_brush_style` | Check brushes against the house style: the brushes and media allowed, licences on the image sources they use, and the brand's colours on their default and palette. Default: the user's saved brushes; `ids` checks any (built-ins included). Returns findings with a `target` (`{ brush, colour? }` or `{ source }`), the checks that `ran` and were `skipped`, and the ids `checked`. Read-only. |
| `list_brush_presets` | Find brushes this host renders: `kind`, `medium`, `family`, `variety`, `tool`, `tag`, `text`, `source` (all, builtin, user), `all`, `offset`, `limit`. Returns `brushes` (id, name, builtin, kind, medium, variety or tool, category, family, engine, tip, size, marks, surface, light) and `total`. Call first. |
| `describe_brush` | One brush by `id`: its full facet `brush` (with its `colour`: default, palette, own), `builtin`, `engine`, `category`, `family` (marks) and `check` for this host (stamp stickers included). Unknown ids are refused with the closest ones. |
| `create_brush` | Save a new brush: `id`, `name`, optional `basedOn`, and the facets, `colour` included (to keep an editor's current brush, pass the `brush` its `get_brush` returns). Normalised and checked for this host (and its sticker library, for stamp tips); refused brushes save nothing. Without `family`, the base's family is derived again when the new facets give another one. Returns `id`, `brush`, `engine`, `problems`, `warnings`. |
| `update_brush` | Change a saved brush: facets to merge in, `unset` facets to drop. Refuses built-ins (duplicate first) and changes that add what the host can't render; keeps what the brush already had for other hosts. A family that only restated the old facets is derived again when the change gives another; one that differs from the facets (set on purpose) stays. Returns `brush`, `changed` paths, `problems`, `warnings` and, when there are any, `kept` (facets this host can't use, left as they were). |
| `duplicate_brush` | Copy any brush, built-ins included, to a saved brush (`newId` default `<id>-copy`, `name`). Returns the new `id` and `brush`; then `update_brush` it. |
| `remove_brush` | Delete a saved brush for good (export it first to keep a copy). Built-ins are refused. Returns `removed`. |
| `check_brush` | Check a brush (`id`, or an unsaved `brush` spec) for a `host` (paint, image, canvas, vector). Returns `ok`, `issues` (facet, severity, reason, fix) and, when refused, `degraded`. |
| `export_brushes` | Library file (pixerate-brushes v2) of the saved brushes or the `ids` given. Returns `file`, for `import_brushes`. |
| `import_brushes` | Add a library `file` (v2, v1 migrated, or a bare list): built-in ids and taken ids are skipped unless `overwrite`. Returns `added`, `replaced`, `skipped`, `problems`. |
| `preview_brush` | Only when the host renders previews: a sample stroke with a brush (`id`, `width`, `height`, `color`, and in the paint editor `paper`: a `list_papers` preset to draw on instead of the canvas's paper, without changing the canvas) as an image, drawn as that host paints it. Without `color` it draws in the brush's own `colour.default` (a light / dark pair takes the side for the paper: light paper, or dark paper for brushes that give off light), else a colour for its medium, made darker or lighter until it reads on that paper, as the brush panel shows it; `color` draws exactly that colour. Returns `id`, `width`, `height` and `color`, the #rrggbb it drew in: check it before judging the colour you see. On vector strokes that includes wet paint (shown settled, which takes a few seconds), the Mixer Brush, smudge and blender (shown over two bands of colour). |
| `add_brush_source` | Add an image (`name`, `image` PNG data: URL, optional `id`, `channel` auto / alpha / darkness / lightness, `invert`, `licence`, `origin`, `overwrite`) as a source for image tips and grain. Returns `id`, `ref` (`source:<id>`), `width`, `height`, `problems`, `replaced`. Then `create_brush` / `update_brush` with the ref in `tip.stamps` or `tip.grain.source`. |
| `import_brush_pack` | Import a Photoshop `.abr` or Procreate `.brush` / `.brushset` (`file` base64 or a data: URL, `fileName`, optional `format`, `prefix`, `licence`, `overwrite`). Returns `format`, `brushes` (id, name, `renderable` here), `sources`, `skipped`, `unsupported`, `licence`, `problems`. Then `preview_brush` and `update_brush` to tune. |
| `list_brush_sources` | The library's image sources (`text`, `offset`, `limit`). Returns `sources` (id, ref, name, width, height, licence, origin, `usedBy` brush ids) and `total`. Call before naming a `source:` ref. |
