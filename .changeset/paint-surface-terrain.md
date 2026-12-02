---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Surfaces can set a terrain for wet paint (#962). `set_surface` takes `terrain: { kind, depth?, scale?, angle?, seed? }`. The kind is `basin` (lowest at the canvas centre), `dome`, `ridges` (parallel ridges `scale` px apart across `angle`) or `hills` (seeded, about `scale` px across). The terrain's downhill is added to every wet layer's flow (a layer's own flow map and the surface's current included), so washes run off rises and pool in hollows. New Rolling hills field surface. The terrain is saved with the surface and follows undo, redo and load; it adds `terrain.depth` / `terrain.scale` surface sliders, and `get_wet_paint` reports `surfaceTerrain`. New `terrainField`, `normalizeTerrain` and `withTerrain` in the wet flow module, computed with + − × ÷ only. Ported to Swift.
