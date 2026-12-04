---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Infection paint (#831): a new `infection` brush facet (`rate`, `jump`, `strength`, `reach`) makes a stroke start an outbreak. As the infection clock runs, the outbreak spreads from the stroke's path only through paint already on its layer, crossing gaps up to twice `jump`, and shifts each pixel it reaches toward the stroke's colour. Bare canvas stops it. Distances are integer chamfer distances, so every implementation reaches the same pixels. Presets `contagion` and `blight`. New agent tools `list_infections`, `advance_infection` (not an undo step) and `cure_infection` (one undo step). React and Svelte `<InfectionPanel>` and Swift `PaintInfectionPanel` sit in the specialty panel and run the clock live. Ported to Swift.
