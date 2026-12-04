---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Colourshift paint (#862): choose a thin-film iridescent paint by the colours it should show. `solve_colourshift` finds the film thickness and refractive index whose face-on and grazing colours over a base come closest to a pair, and returns the colours it really shows and whether they are close. Adds the `chameleon-magenta-green`, `chameleon-copper-teal` and `chameleon-blue-gold` presets and a colour-pair `<ColourshiftPanel>` in React and Svelte (and `PaintColourshiftPanel` in Swift).
