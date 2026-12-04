---
"@pixerate/editor": minor
---

Vector pattern paints (#568): fill or stroke a path with a symbol tiled in a grid, brick or hex layout, with cell size, spacing, row offset, scale, angle and origin. Editing the symbol updates every pattern. New `vector.listPatterns`, `vector.makePattern`, `vector.setPattern` and `vector.expandPattern` commands. Patterns render in the canvas, SVG (round-tripping their settings, and foreign SVG `<pattern>` elements now import as symbols instead of being dropped) and PDF; Lottie export uses the motif's first colour with a note.
