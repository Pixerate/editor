---
name: pixerate-brushes-design
description: The brush design workflow in the Pixerate brush library - turning a description ("a soft pink highlighter", "chalk for canvas strokes", "make this brush work in the vector editor") into a saved brush, by picking the nearest preset, changing only the facets that matter, checking it against the host that will use it and previewing it. Use when asked to make, design, customise, adapt or port a brush, or when create_brush, check_brush or list_brush_presets are available. Load with pixerate-brushes, which lists every tool.
metadata:
  kind: workflow
  reference: pixerate-brushes
---

# Designing a brush

A brush is a preset with a few facets changed. The presets already hold good settings for each
medium (pencil grain, ink velocity, watercolour water), so the fastest good brush starts from
the nearest one and changes two or three facets: the colour, the tip, how it feels. What a brush
may use depends on the editor that will paint with it: check it against that host before saving.

This skill is the method. `pixerate-brushes` has the full tool reference.

## Goal and quality bar

- The brush is saved under a clear `id` and `name`, with a truthful `medium` and `variety`.
- `check_brush` for the host it is for returns `ok: true`; any warnings are understood.
- It differs from its base preset only where the request asks (`describe_brush` shows it), and
  its `family` is the kind of paint it now is.
- Built-in presets are untouched.

## Inputs to confirm

Ask when you cannot tell from the request; say what you assumed when you can.

- **Host:** which editor will use it (paint by default; canvas strokes take only dry dab brushes,
  vector strokes dry and wet dab brushes, the Mixer Brush, smudge and blender; the image editor no
  wet, thick or particle brushes).
- **Medium and character:** what it imitates (pencil, ink, chalk, watercolour, marker…), and
  the size, softness and texture.
- **Colour:** a default colour or palette, or the user's own colour (the default).

## Working method

1. **Find the base.** `list_brush_presets` with `family` (what the paint does: `wet`,
   `metallic`, `glow`…), `medium` or `variety`, or `text`. Pick the closest; `describe_brush` it
   to read its facets.
   **Check:** the base's `check` is `ok` for the target host (or `check_brush` with `host`).
2. **Create from it.** `create_brush` with a new `id`, `name`, `basedOn` and only the facets
   that change: `variety` for what it is now, `colour.default` / `colour.palette`, `tip`
   (size, hardness, roundness, angle), `dynamics`, `behaviour.grain`.
   **Check:** `problems` is empty or understood; nothing refused.
3. **Check it for the host.** `check_brush` with `id` and `host`. A refusal names the facet and
   fix; its `degraded` brush is a good next spec.
   **Check:** `ok: true`. With a house style, `check_brush_style` with `ids: [id]` too: the
   medium, colours and image-source licences are the house's.
4. **Look at it.** `preview_brush` when available; then `update_brush` to tune (each call
   returns the paths `changed`).
   **Check:** `describe_brush` shows the intended facets.

## Decision table

| Situation | Approach |
| --- | --- |
| A colour variant of a preset | `basedOn` it, set `colour.default` (and a `palette`), keep everything else. |
| For canvas strokes | Base on a dry preset (pencil, pastel, charcoal, marker, ink); no wet surface, particles, stickers or tools; no light. |
| For vector strokes | As canvas, but a wet surface (watercolour, gouache, wet oil), the Mixer Brush and the smudge and blender tools work too; no thick paint, particles, stickers, erasers or wet tools. |
| A brush that must work in another editor | `check_brush` with that `host`, then `create_brush` from its `degraded` brush under a new id. |
| A texture (chalk, charcoal, dry brush) | Raise `behaviour.grain` (0.8..1) and add `dynamics.sizeJitter`; test on rough paper. For texture that shows on any paper, give the tip its own grain: `tip.grain` `{ source: "sanded", depth: 0.6 }` (paint editor; other hosts paint without it). |
| A texture for the image editor | It ignores `behaviour.grain` and `tip.grain`: keep grain 0 and build texture from `dynamics.opacityJitter` (0.4–0.7), a little `sizeJitter` and `scatter` (at most 0.25), with `tip.spacing` at most 0.08 so the dabs merge into one stroke. Separate blobs in `preview_brush` mean the spacing or scatter is too high. |
| Hair, fur, whiskers, grass (many fine lines per stroke) | `marks` particles: base on `hair-strands` (straight strands), `flow-fur` (follows the stroke) or `orbit-curls` (curls); family `strands`. A `bristle` tip only streaks one band of paint. Paint editor only. |
| Matching a stroke you are shown | Read it before picking a base: separate fine lines are particles; square, cut-off ends and a finely serrated edge are a low `tip.roundness` (about 0.1–0.4, with `angle` 90 and `dynamics.rotation` `stroke`), while rounded ends and a smooth edge are roundness near 1. Read the ends, not the width: the sample S-curve's width barely changes with roundness, and the `round`, `flat` and `chisel` names don't change the stroke at all; soft bleeding edges and pooled rims are wet watercolour, not an airbrush; bands of colour dragged along the stroke are a tool or a vortex. A preview in a medium's fallback colour means the brush has no colour of its own: leave `colour.default` unset. Compare `preview_brush` with it and stop when width, edge and texture match: an effect pushed past the reference (more turns, more pull, more jitter) is further off, not closer. |
| A brush from an image (a scanned mark, a leaf, a texture) | `list_brush_sources`, or `add_brush_source` with the PNG (keep its `licence`); then `tip` `{ shape: "stamp", stamps: ["source:<id>"] }`, spacing 0.2–0.4, `dynamics.angleJitter`, `flip` and a little `scatter`. The image as grain instead: `tip.grain.source`. Paint editor only. |
| Glitter, sparkle, metal flake | `basedOn` `fine-glitter` (shimmer), `gold-glitter` or `holographic-glitter` (chunky rainbow); set `glitter.size` for the flake size and a dark `colour.default` so flashes stand out. Paint editor only (it needs the film channel). |
| Reflective liquid metal, mercury or molten gold | `basedOn` `liquid-metal`, `liquid-gold` or `liquid-chrome` (`behaviour.surface` `thick`, high `metallic` and `gloss`, and `reflection` 0..1 to mirror surrounding canvas paint and studio highlights). Family `metallic`. |
| Acrylic paint (opaque, satin, covers cleanly) | `basedOn` `acrylic` (`behaviour.surface` `thick`, low `thickness`, no `exchange.pickup`: even 0.05 mixes visibly with the paint under it); raise `thick.thickness` for heavy-body acrylic, `thick.thinner` for a thin glaze. For day-glo use `fluorescent-acrylic`. Paint editor only. |
| Heavy sculptural impasto or marbled palette-trowel paint (deep cast shadows, folded lips, dark collision creases, glossy crests) | `basedOn` `heavy-impasto` (sculptural heavy-body oil), `heavy-trowel` (`applicator: "trowel"` with marbled `across-tip` gradient ribbons and scalloped edge berms), or `heavy-mound` (high-relief tube mounds); set `behaviour.thick.sculpt` (0..1) and high `gloss` / `thickness`. Family `thick`. |
| Oil-slick / rainbow thin-film puddle (swirling multi-order iridescent bands that flow and settle after painting) | `basedOn` `oil-slick` (or add `iridescence.contour` 0..1 and `iridescence.settle` 0..10 s to any iridescent brush) over a dark `colour.default`; keep gloss high (`behaviour.surface: 'thick'`). Paint editor only. |
| Velvet, flocking, plush, brushed pile | `basedOn` `velvet` (all-round), `crushed-velvet` (high `flock.crush`, long pile) or `flock-powder` (short pile, low sheen); a dark or rich `colour`. Paint in the direction the pile should lie, and check it at two opposite `set_view_tilt` angles. |
| Encaustic, hot wax, melted and fused colour | `basedOn` `encaustic-wax` (all-round), `wax-glaze` (low `encaustic.melt`, high `flow` and `blend`: pools, mixes and runs out of its stroke) or `beeswax-impasto` (high melt, low flow: keeps its knife texture and stays put); `flow` sets how far molten wax runs onto the paper around it. Then `paint_heat` over the strokes to melt them together, and `set_canvas_tilt` first (90° for an upright sheet) with the heat kept on below the strokes for drips that run one way; high `flow` drips furthest. |
| Puff paint, 3D fabric paint, heat-raised foam or smooth marshmallow clouds | `basedOn` `puff-paint`, `foamy-puff`, `quick-puff` (porous heat-activated), `cloud-puff`, `sponge-puff` (porous `puff.instant`), `marshmallow-puff` (`style: "marshmallow"`, `instant: true` smooth billowing clouds with warm crease tinting), or `expanding-foam` (`style: "marshmallow"` heat-activated); needs `behaviour.surface` `thick`. Paint editor only. |
| Colour-changing ink: appears in the sun, or when wet ("magic water") | `basedOn` `sun-ink` / `sun-tint` (`photochromic.uvColor`) or `magic-water-ink` / `rain-reveal` (`hydrochromic.wetColor`); keep `colour.default` near the paper colour so the mark only shows when triggered. A dry brush (not `behaviour.surface` `wet`). Paint editor only. |
| A marbling tool (a custom comb or rake, a drop dispenser) | `basedOn` `marbling-comb` or `wide-comb` and set `marbling.tines`, `marbling.spacing` and `tip.size` (the reach is half the tip); `ink-drop` with `tip.size` as the drop diameter. Works only on a marbling bath. |
| Day-glo / fluorescent paint (vivid in daylight and glows under UV) | `basedOn` `fluorescent-acrylic` (thick impasto), `fluorescent-marker` (smooth ink), `fluorescent-spray` (splatter mist) or `fluorescent-bristle` (textured bristle); keep `fluorescence.invisible: false` for visible daylight colour + UV glow (or set `invisible: true` / base on `uv-marker` for hidden UV-only ink). |
| Glow-in-the-dark paint (stars on a ceiling, a hidden night scene) | `basedOn` `glow-paint` (broad), `glow-pen` (fine) or `faint-glow` (dim wash); set `phosphor.color` for the glow and keep `colour.default` pale. A dry brush. Paint editor only; shown with the room light off. |
| Water-ripple distortion (concentric waves radiating outward) | `basedOn` `water-ripple` (gentle clear ripples) or `shockwave-ripple` (wide, bright-crested wave); tune `marks.reach`, `marks.amplitude`, `marks.wavelength`, `marks.damping` and `marks.sheen` (`marks.kind: "ripple"`). Paint editor only; warps existing paint across unlocked layers at and below the active layer. |
| Optical refractive prism / crystal lens paint (bends and splits underlying colours into rainbow dispersion) | `basedOn` `prism-paint` (`applicator: "prism"` faceted ridges) or `crystal-lens` (`applicator: "gloop"` smooth droplets); `behaviour.surface` `thick` with `behaviour.thick.refraction` 0..1 and high `gloss`. Paint editor only (falls back softly elsewhere). |
| Rapid-cycling rainbow paint (colours spin rapidly right after lifting the pen, then settle onto a rainbow stroke) | `basedOn` `prism-sweep` (smooth ink), or add `motion.cycleDuration` (0..10 s) and `motion.cycleTurns` (0.25..20) with a multi-stop gradient in `colour.default` (`paintSource`) on any thick or dab brush. Paint editor only. |
| A light brush (neon, glow) | `light.amount`, and paint it on dark paper; a highlighter keeps `light.spill.radius` 0. |
| A colour that depends on the background (chalk, white ink) | `colour.default` as a light / dark pair `{ light, dark }`: the editor takes the side for its colour scheme when the brush is chosen. |
| A shape as the tip (stars, leaves, a logo) | `tip.shape` stamp with `stamps` (an editor stamp or a ref from `find_stickers`), continuous marks; it paints in the user's colour. Keep the sticker's colours with `marks` objects. Paint editor only. |
| A spray can or mist | `basedOn` `spray-can`, or `medium` spray with `marks` scatter (`density`, `size`). Paint editor only. |
| From a brush pack the user owns (.abr, .brushset) | `import_brush_pack` with its `licence`, pick the closest imported brush, then `update_brush` its feel (pressure, jitter, grain): packs import tips, not dynamics. |
| A change to a built-in | `duplicate_brush`, then `update_brush` the copy. |
| Tune a brush from a host that can't paint all of it | `update_brush` there: what the host can't use is kept (`kept`), not stripped; refused only if the change adds it. |

## Recipes

**A pink highlighter.** `create_brush` `{ id: "pink-highlighter", name: "Pink highlighter",
basedOn: "highlighter", colour: { default: "#ff6ec7" } }`, then `check_brush`.

**Chalk on a blackboard, for canvas strokes.** On the canvas host, `create_brush`
`{ id: "board-chalk", name: "Board chalk", basedOn: "chalk", colour: { default: { light:
"#334155", dark: "#f8fafc" } } }`: white chalk in dark mode, slate on light paper.

**A charcoal brush from a scan.** `add_brush_source` `{ name: "Charcoal scan", image: <PNG>,
channel: "darkness" }` → `create_brush` `{ id: "scan-charcoal", name: "Scan charcoal", basedOn:
"charcoal-stick", tip: { shape: "stamp", stamps: ["source:charcoal-scan"], spacing: 0.25, grain:
{ source: "rough", depth: 0.5 } }, dynamics: { angleJitter: 0.3, flip: "xy" } }` → `preview_brush`.

**Port a wet brush to vector.** `check_brush` `{ id, host: "vector" }`; `create_brush` from the
`degraded` brush with `id` `<id>-vector`; `check_brush` again.

## Pitfalls

- **Starting from nothing.** A brush without `basedOn` gets engine defaults (a hard round dab);
  it rarely looks like the medium asked for.
- **A host that refuses the base.** A wet or particle preset can't be the base of a canvas
  brush, nor a thick (impasto) preset of a vector one; set `behaviour.surface` to `dry` (vector
  also takes `wet`) or start from a dry preset.
- **A wash that previews like an airbrush.** A soft watercolour wash and a soft airbrush look
  alike in a small preview. When the request or the stroke says watercolour or wash, keep
  `behaviour.surface: "wet"` (base on `watercolor-wash` or `watercolor-round`) and check that
  `describe_brush` reports family `wet`, not `spray`.
- **Lists replace.** Giving `colour.palette` or `tip.stamps` replaces the whole list; include
  every entry you want.
- **Changing a built-in.** `update_brush` refuses built-ins; duplicate first.

## Tools used

- `list_brush_presets`, `describe_brush`: find the base preset and read its facets.
- `create_brush`, `update_brush`, `duplicate_brush`: make and tune the brush.
- `check_brush`: prove it works for the host, and get a degraded spec when it doesn't.
- `check_brush_style`: hold the brush to the house media, colours and source licences.
- `preview_brush`: look at a sample stroke when the host renders previews.
- `add_brush_source`, `list_brush_sources`: images for image tips and grain.
- `import_brush_pack`: tips and grain from a Photoshop or Procreate pack.
