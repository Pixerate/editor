---
'@pixerate/swift': patch
---

Swift paint now matches TypeScript in three places it had drifted (#1098, #1099):

- A wet Blot stroke lifts the thin film (iridescence, glitter) and flocked velvet pile that wet strokes laid, as well as the wet paint.
- A vortex stroke that carries no thermochromic or fluorescent ink swirls the ink already on the layer without adding any.
- Filling a layer at opacity 0.5 or more removes its thermochromic ink, as it already did for photochromic, hydrochromic and glow-in-the-dark ink.

Two new paint conformance scenarios, `wet-blot-film` and `reactive-ink-vortex-fill`, cover them.
