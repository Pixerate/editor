# [svelte/image-editor] Host Sidebars Built From `layerPanels` Missed the Masking Panels

- **Area**: `layerPanels` (core `layers/panel.ts`), Svelte `LayerPanel`
- **Symptom**: An app that lays out its own sidebar from `layerPanels` + `LayerPanel` (Pixerate's Image Studio) had no Refine Edge, Check Edge, Show Last Change, Separate Subject, Channels, Paths, Edge Colour or vector mask edge controls, and a layer with a mask showed a "Panel mask" placeholder. Only the editor's own `ImageEditor` and `LayersPanel` mounted them.
- **Root Cause**: New panels were mounted directly in `ImageEditor.svelte` / `LayersPanel.svelte`; `layerPanels` and `LayerPanel` were not updated, and `layerPanels` already returned a `mask` id that `LayerPanel` had no case for.
- **Solution**: Every panel a feature adds must be reachable through `layerPanels` and rendered by `LayerPanel` (`selection` includes Refine Edge; `channels`, `paths` and `mask` are their own ids). `image-editor-controls.svelte.test.ts` mounts every id `layerPanels` returns and fails on a placeholder.
