---
"@pixerate/editor": minor
---

Chart and diagram UI components say how to read them (Pixerate/surreal-ui#38): every descriptor from `uiComponents()` and `diagramUiComponents()` has `encodings` (schemas `UiEncoding`, Pixerate/schemas#104). Each one gives a visual channel, the data field it shows and its meaning, or marks a part as `decoration` that shows no data, such as gridlines, a braid's twists or a mind map's angles. The tables are exported as `CHART_UI_ENCODINGS` and `DIAGRAM_UI_ENCODINGS`. Encodings are part of each content hash, so every hash changes, and the chart UI contracts are regenerated.
