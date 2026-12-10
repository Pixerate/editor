# Marbling (suminagashi)

Marbling turns a layer into a **bath**: still water of a ground colour on which ink floats. Drops of ink spread into discs and push everything already floating outward into rings; a stylus or comb drags the floating ink into feathers, chevrons and curls. When the pattern is right, **print** the bath to keep it as ordinary paint.

## How it works

- A bath (`doc.marbling[layerId]`, saved as `marbling`) is its `ground` colour and a list of operations: drops, straight comb teeth and stylus steps. Each drop is kept as an outline that every later operation moves forward (a drop pushes points outward keeping area; a comb tooth drags them along its line, less with distance; a stylus step drags them within its reach). Outlines gain points where the ink stretches, so threads stay sharp. The layer's pixels are the outlines filled, newest on top, antialiased.
- Each tool call or marbling brush stroke is **one undo step**. A bath holds at most 4000 operations and 2,000,000 outline points; past that, print it and start a new bath on a layer above.
- A drop costs about the number of outline points, so it stays quick at canvas size; long stylus paths cost more than straight comb passes.

## Tools

1. `start_marbling` (`ground`, default `#f4efe4`) on a pixel layer. A layer that already has a bath, wet paint or a stroke layer is refused.
2. Lay ink: `drop_marbling_ink` (`points`, `radius`, `color`), or a seeded classic pattern with `apply_marbling_pattern` (`stone`, `nonpareil`, `feathered`; `inks`, `seed`).
3. Move it: `comb_marbling` for straight passes across the whole bath (`from`, `to`, `tines`, `spacing`, `strength`, `sharpness`), `drag_marbling` for curved paths (`points`, `tines`, `spacing`, `reach`, `strength`).
4. `get_marbling` to read the baths (operations, drops, combLines, dragSteps, inks, inSync).
5. `print_marbling` to keep the pattern and end the bath.

By hand, the brushes do the same: **Ink drop** (`ink-drop`, drops of the stroke colour along the stroke), **Stylus** (`marbling-stylus`), **Comb** (`marbling-comb`, 7 teeth) and **Wide comb** (`wide-comb`, 12 teeth). The `marbling` facet: `action` drop or drag, `tines`, `spacing`, `strength`; a drag's reach is half the tip size. Marbling brush strokes lay no paint of their own.

## Best practice

- **Drop concentric rings first.** Dropping several inks at the same point, one after another, makes a bullseye whose rings later combs pull into feathers.
- **Comb in straight passes for classic patterns.** Back-and-forth passes with one tooth (`tines` 1) a rake-width apart make get-gel; a fine comb (`tines` 30+, small `spacing`, `sharpness` 1.5–3) through that makes nonpareil; alternating direction of each pass makes chevrons.
- **Use a stylus for figures.** `drag_marbling` with `tines` 1 and a small `reach` draws hearts (a straight pull through a drop) and curls.
- **Match the ground to the print.** The ground is the paper the pattern prints on; dark grounds make jewel-like inks glow.

## Pitfalls

- Ordinary brushes refuse a bath: print it first, or paint on another layer.
- An edit other than marbling (a fill, filter or eraser through another tool) breaks the bath's sync: further marbling is refused with `inSync` false. Undo that edit, or print the bath and start again.
- Transforms refuse a layer with a bath; merging a bath layer, or clearing it, ends the bath (its pixels are kept).
- Stroke layers can't hold a bath.
