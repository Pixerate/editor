---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Molten encaustic wax drips on a tilted canvas. Instead of spreading downhill as an even film that thinned to a translucent glaze within about 10 px, the wax sags to its downhill edge, carrying its colour, and breaks into a few seeded drips (`waxDripLane`, the same canvas and tilt always give the same ones) that run straight downhill as opaque beads with an opaque trail while the canvas under them stays past the melt point. Runnier wax drips sooner and faster (Wax glaze furthest, Beeswax impasto barely sags); drips stop on a cool canvas or when the wax feeding them is spent, and volume is kept. With the heat held on an upright canvas, flow-1 wax drips 100 px or more within a few hundred passes. Flat canvases behave as before. New exports: `waxDripLane`, `waxDripBead`, `WaxDripLane`. The Swift engine matches the TypeScript pixels; the `encaustic` scenario gains an upright drip step.

Also: the optional `prosemirror-markdown` peer is pinned to `1.14.0`. Version 1.14.1 drops the opening `**` of bold text that holds an escaped pipe in a GFM table cell, and changes how heading cross-references survive a markdown round trip. The pin will be loosened once a later release passes those round trips.
