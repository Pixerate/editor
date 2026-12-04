---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Charts can be drawn as small multiples (#567): `facet: { by, columns, sharedY }` splits a bar, line or area chart into a grid of matching panels, one per series (titled in its colour, no legend) or one per category (every series in each, with the legend). Panels fit the width (at least 140 px each) or take a number per row, share one value range unless `sharedY` is false, and label categories along the bottom row only. Layout warns `panels-small` when panels get too small and `facets-skipped` when the chart cannot be split. New agent tools `set_chart_facets` and `remove_chart_facets`, a Panels control in the React, Svelte and SwiftUI inspectors, and Office export notes that it saves one chart. Dragging values is off inside panels.
