---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Weathering paint (#861, surface-aware deposit): a new `weathering` brush facet (`recess`, `ridge`, `metal`) lays paint where the surface under it lets it, read from the layer's thick paint: washes settle in hollows, dry-brushing catches raised edges, rust blooms on metal. Presets `grime-wash`, `dry-brush-edge` and `rust-bloom`; `paint_stroke` reports `weathering.kept`. The brush editor shows the controls in React, Svelte and Swift.
