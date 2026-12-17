---
"@pixerate/editor": patch
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
"@pixerate/swift": patch
---

GPU lighting keeps each editor's layer textures apart and frees them when a layer or editor goes away, stays within a memory budget (`GPU_LIGHTING_PIXEL_BUDGET`, past which layers light on the CPU), and during a stroke uploads and relights only the tiles that changed. The view recomposites in full when light emitters change (no stale lighting at the dirty rect's edge), point-light drags in the panels apply once a frame, metallic paint looks the same live as in exports, a zero-intensity point light no longer weakens sculpt shadows, and Metal readback synchronizes managed textures on Intel and AMD Macs.
