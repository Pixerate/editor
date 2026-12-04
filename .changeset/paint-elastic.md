---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Elastic paint (#832): strokes that stay springy after the pen lifts. A brush with the new `elastic` facet (`tension`, `damping`, `pins`; presets `rubber-band` and `slack-line`) paints on a stroke layer. As the elastic clock runs, the stroke pulls toward straight between its pins and settles, and is redrawn along its new path. Agent tools `list_elastic`, `pluck_elastic`, `advance_elastic` and `cure_elastic`, and an `<ElasticPanel>` in React and Svelte (`PaintElasticPanel` in Swift).
