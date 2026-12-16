---
"@pixerate/editor": minor
---

`preview_brush` takes an optional `paper`: a preset id from `list_papers` to draw the sample stroke on instead of the canvas's paper, so an agent can see how a paint lands on cotton canvas, black card or any other paper before choosing it. The canvas is not changed. The default colour is chosen to read on that paper, and an unknown id is refused with the closest ones. In TypeScript and Swift; a host whose renderer draws on one paper only refuses `paper`.
