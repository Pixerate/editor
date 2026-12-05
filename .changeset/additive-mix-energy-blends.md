---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': patch
---

Image editor: over-to-additive layer mixing, two energy blend modes, alpha-correct pass-through groups and one aspect-crop solver (#652).

- **`additiveMix`** (0..1, default 1) on any pixel, shape, type, smart object, annotation or isolated group layer blends between the normal composite (1) and adding the layer's light to what is below (0) in one pass, for glows and light wraps. The 8-, 16- and 32-bit compositors agree (`blendTile`'s new `additiveMix` argument, `additiveMixPixel`). It is saved only below 1, refused with the reason on adjustment layers, pass-through groups, pigment layers and layers with layer effects (`additiveMixRefusal`), and written to PSD as an ordinary composite with a warning. `set_layer_properties` takes `additiveMix` (one undo step) and `list_layers` reports it while below 1. The React and Svelte `<LayersPanel>` have an Over / Add slider.
- **`hypotenuse`** (`√(Cb² + Cs²)`) and **`geometric`** (the harmonic mean `2·Cb·Cs / (Cb + Cs)`, 0 where both are 0, under the name compositing apps use) are image-only blend modes: `IMAGE_BLEND_MODES` (with `isImageBlendMode`, `normalizeImageBlendMode`, `IMAGE_ONLY_BLEND_MODES`) lists them after `BLEND_MODES`, which the paint editor, brushes, layer effects and their conformance contracts keep unchanged. Layers, adjustment layers and smart filters accept them; PSD export writes them as Screen and Darken with a warning.
- **Pass-through group opacity** now mixes in premultiplied alpha where the group changes a pixel's alpha, so content over transparency keeps its colour instead of darkening toward black (red at half opacity was dark red). Pixels whose alpha the group leaves alone mix exactly as before. The Swift raster compositors (`PixerateRaster`) match.
- The crop panel's aspect presets and the `aspect-ratio` house-style check now use `solveAspectCrop`, the solver behind `crop_to_aspect`, which also refuses a single edge that leaves no room for the box.

Adjustment layers (curves, levels, colour adjustments) already run on straight-alpha pixels, so an anti-aliased edge gets exactly the opaque result; tests now hold that at 8, 16 and 32 bits, and no pre-divide option is needed.
