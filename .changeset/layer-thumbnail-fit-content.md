---
'@pixerate/editor': minor
'@pixerate/editor-svelte': minor
---

`getLayerThumbnail` / `getLayerThumbnailDataURL` take `fit: 'content'`, which frames a pixel layer's own pixels (its content bounds with a small margin) instead of the whole canvas, so a small subject on a large layer stays visible. `LayersPanel` takes `thumbnailFit` to use it, and keeps a thumbnail's aspect ratio inside its square.
