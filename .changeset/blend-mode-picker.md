---
'@pixerate/editor': minor
'@pixerate/editor-svelte': minor
'@pixerate/editor-react': minor
---

Layer Properties can now change a layer's blend mode. The read-only "Blend Mode" line is replaced by `BlendModePicker`: a disclosure showing the current mode as a small swatch, which opens to every image blend mode as swatch tiles in their groups (Pass Through first for groups). Hovering a tile with a mouse previews the mode on the canvas without history; choosing one is one undo step. Hosts can put their own ways to blend the layer above the modes: `LayerPanel`'s `blendActions` snippet (Svelte) or `BlendModePicker`'s `actions` (React), with `blendModesLabel` / `modesLabel` for the heading. Core adds `IMAGE_BLEND_MODE_GROUPS`, `imageBlendModeInfo` and `renderBlendModeSwatch`.
