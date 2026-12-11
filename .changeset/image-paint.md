---
'@pixerate/editor': minor
'@pixerate/editor-react': patch
'@pixerate/editor-svelte': patch
'@pixerate/swift': minor
---

Image paint. Brushes can paint the pixels of any reference image into view, as if the picture lay under the canvas: add the image (`addImageSource`, `add_image_source`: a PNG, or a URL the host's image resolver accepts), then `setImagePaint` / `set_image_paint` with a `fit` (fill, fit, stretch or none). It works like effect paint fixed to the canvas, with no effects provider: wet and impasto brushes drag through it and the image's transparency paints nothing. The image is saved with the painting, so replays, reloads and the Swift editor paint the same pixels. A host still making the picture can register it as preparing (with progress) or failed; the brush can be set to it, strokes are refused with the reason until it is ready, and the colour panel's paint well shows its state, with a fit menu. `canvasSnapshot` / `get_canvas_snapshot` returns the canvas (all layers, the layers below the active one, or chosen layers) as a PNG with a content hash, for a host that makes a picture from the painting. Agent tools: `add_image_source`, `prepare_image_source`, `fail_image_source`, `list_image_sources`, `remove_image_source`, `set_image_paint`, `get_image_paint`, `get_canvas_snapshot`.
