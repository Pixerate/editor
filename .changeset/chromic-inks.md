---
"@pixerate/editor": minor
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
"@pixerate/swift": minor
---

Photochromic and hydrochromic ink: `photochromic { uvColor, threshold }` and `hydrochromic { wetColor, threshold }` brush facets lay ink that shifts toward a second colour under the UV light or sunlight (`set_uv_light`, `ambient` 1 for sunlight) or where the paper under it is wet (any wet paint, e.g. the Add water tool), and back again in the shade or as it dries. Both share a new per-layer chroma channel (`doc.chroma`, saved as `chroma`), painted by a twin of the stroke and following the layer through every edit; new paint covers the ink and erasers take it away. New presets `sun-ink`, `sun-tint`, `magic-water-ink` and `rain-reveal`; Photochromic and Hydrochromic specialty kinds with brush editor controls and guides that offer sunlight, the blacklight and the Add water brush; the `chromic` module (`ChromaCache`, `chromaCode`, `decodeChroma`, …) is exported from `/paint-editor`. The Swift port matches the TypeScript pixels.
