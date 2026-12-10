---
'@pixerate/editor': minor
'@pixerate/editor-react': patch
'@pixerate/editor-svelte': patch
'@pixerate/swift': minor
'@pixerate/conformance': minor
---

Raster images in the vector editor: a new `VectorImageNode` (`type: 'image'`) holds an `href` (an absolute URL, a site path such as `/assets/…`, or a `data:` URL) drawn over a box (`x`, `y`, `width`, `height`) with SVG `preserveAspectRatio`, plus any node's opacity, blend mode, filters and `transform`. `parseVectorSvg` reads `<image href|xlink:href>` (it used to drop them) and `vectorDocumentToSvg` writes them back as `<image>`, so layered SVGs of raster layers and editable text round-trip through the vector editor. Images render (`VectorRenderImage`, drawn by `<VectorCanvas>` in React and Svelte), select and hit-test by their box, and move, rotate and scale like other nodes (a positive scale changes the box; a mirror or skew stays in the transform). New agent command `vector.addImage`; `vector.list` reports an image's `href`, `box` and `preserveAspectRatio`; the `image` layer kind. PDF and Lottie exports leave images out with a note. Swift: the same image nodes headlessly (`vector.addImage`, bounds, hit-testing, transforms, render data, SVG `<image>` import and export, the `image` layer kind), so the new `images` conformance scenario runs on both.
