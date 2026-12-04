---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Charts: a `direct` legend position names each line or area series at the end of its line, in its colour, instead of a legend. Close line ends are pushed apart, and charts that cannot take them (bars, horizontal, a secondary axis, trendlines, a reversed category axis, or names wider than 30% of the chart) draw the legend at the top with a `legend-moved` warning that says why. Office export writes a series-name label on each line's last point with no legend, and import reads that back as `direct`. The React, Svelte and SwiftUI inspectors list the new position (#572).
