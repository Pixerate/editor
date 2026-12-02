---
"@pixerate/editor": minor
---

Image editor: `crop_to_aspect` crops to an aspect ratio without computing the box (#652). With no edges it takes the largest centred box; with one edge (`left`, `top`, `right` or `bottom`) it keeps that edge and fits the largest box along it; with two or more it keeps those and moves the last one not given to reach the ratio, refusing with the reason when that edge would leave the image. The solver is `solveAspectCrop` in the image-editor geometry. The photo-correction skill now crops to a ratio with it.
