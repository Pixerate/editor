---
"@pixerate/editor": minor
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
"@pixerate/swift": minor
---

Glitter paint: a `glitter` brush facet (`amount`, `size` 1.5 / 3 / 6 / 10 px, `holographic`) lays mirror flakes in the paint that flash one by one as the light or view tilt moves. Flakes live in the layer's film channel, so they save, undo, move and warp with it, and each flake's place and tilt come from a hash of its cell, so every render matches. Holographic flakes flash in rainbow colours, and flakes on a thin film take its colours. New presets `fine-glitter`, `gold-glitter`, `holographic-glitter` and `colourshift-flake`; a Glitter specialty kind with brush editor controls and a Tilt view guide; agents set it through `set_brush` / `create_brush`, and `check_brush` refuses it on hosts that lay no film. The Specialty panel's tilt section is now titled "Iridescence, glitter & view tilt".
