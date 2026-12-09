---
"@pixerate/editor": minor
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
"@pixerate/swift": minor
---

Puff paint: a `puff` brush facet for thick paint (`expansion`, `threshold`, `foam`) lays paint that swells into a raised, matte, slightly paler and bubbly bead where the canvas heat passes its threshold, like fabric puff paint under a heat gun. Strokes lay an unpuffed charge in a new optional puff channel of the layer's thick paint (saved, moved, warped and erased with it); `paint_heat` and `advance_heat` puff it once, for good, baking it into the relief, and return `puffed` (layer, bounds, pixels). New presets `puff-paint`, `foamy-puff` and `quick-puff`; a Puff paint specialty kind with brush editor controls and a heat guide; thumbnails show puff brushes puffed; hosts without the paint editor's heat refuse it. The Swift port matches the TypeScript pixels.
