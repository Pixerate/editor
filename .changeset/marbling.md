---
'@pixerate/editor': minor
'@pixerate/editor-react': patch
'@pixerate/editor-svelte': patch
'@pixerate/swift': minor
---

Marbling (suminagashi). `start_marbling` turns a layer into a bath of ink on water; drops spread into rings that push earlier ink aside, and straight combs or a curved stylus drag it into feathered, chevron and nonpareil patterns. Each drop is kept as an outline moved forward by every later operation, so edges stay sharp and a new drop costs about the size of the outlines, not the canvas. The new brushes Ink drop, Stylus, Comb and Wide comb (the `marbling` facet) marble by hand; agents use `drop_marbling_ink`, `comb_marbling`, `drag_marbling`, `apply_marbling_pattern` (stone, nonpareil, feathered), `get_marbling` and `print_marbling`, which keeps the pattern as paint.
