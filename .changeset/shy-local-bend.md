---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Shy paint now flinches locally. When a later stroke comes near a shy stroke, only the part nearest it bends or bulges away. The shift falls off smoothly with distance from the nearest point, so the far parts stay exactly where they were laid, and the paint stays joined where the moved part meets the still part. A new `falloff` setting on the `shy` facet (8..400 px, default 48) sets how far along the stroke one flinch spreads. The bend is never narrower than twice the move.

`shyMoves` now reports `at` (the point it flinched from) and `area` (the pixels that changed). `moved` is the move of the part that moved most, and `offset` is the furthest any part sits from where it was laid. `list_shy` reports `falloff` and the same `offset`. Saved shy entries carry each part's shift as `bend`, and documents saved before this change still load. `recover` brings each part home by its own distance. The shy panels in React, Svelte and SwiftUI show the furthest move. `moveShyFootprint` is replaced by `warpShyFootprint`, `shyShape` and `shyBend`.
