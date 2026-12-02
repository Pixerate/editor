---
'@pixerate/editor': minor
---

A 3-D chart paradigm on a strings-only three kit (Pixerate/surreal-ui#38). `@pixerate/editor/three-kit` exports `THREE_KIT` (the 3-D chart renderer with three.js as one minified script that sets `window.pixerateThree`, for sandboxed pages that load nothing), its guide, files, version and hash; `mountChart3d` draws a chart with HTML labels, focus and tooltip, and talks to its host with `PageMessage`s. `uiParadigms()` (`@pixerate/editor/chart`) lists `chart-3d`: a bar chart in 3-D whose `page(data, { kits })` is a whole sandboxed page, and whose descriptor (group `paradigm`, platform `html-page`) names its `kits`, what it `needs` (`script`, `webgl`) and its `chrome` (a `toggle-group` bound to its `view` state), with a `table` fallback and encodings. The `UiDescriptor` mirror gains `chrome`, `kits` and `needs` (Pixerate/schemas#105).
