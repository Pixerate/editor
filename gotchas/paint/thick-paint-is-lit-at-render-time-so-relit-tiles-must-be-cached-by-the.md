# [core/paint-editor] Thick Paint Is Lit at Render Time, So Relit Tiles Must Be Cached by Their Inputs' Identity

- **Issue / Symptom**: Moving the light, or painting one impasto dab, relit every tile of every thick layer and made strokes stutter on large canvases.
- **Root Cause**: A lit tile depends on its colour tile, its material tile, the light and the height of nine tiles (slopes reach across tile borders). Without a cache every composite relights everything.
- **Solution / Workaround**: `LitCache` keeps each lit tile with the identities of its inputs (colour, material, the 3 × 3 height tiles, the light key) and reuses it while they are the same objects. The live impasto stroke hands out new `Tile` objects for the height tiles it touched (`ThickStrokeDriver.channels()`), so only those and their neighbours relight. The layer's own pixels stay the unlit colour (albedo); exports, PSD layers and merges use the lit pixels, and merging drops the upper layer's relief.
