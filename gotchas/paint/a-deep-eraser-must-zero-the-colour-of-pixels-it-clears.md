# [core/paint] A Deep Eraser Must Zero the Colour of Pixels It Clears

- **Issue / Symptom**: In a 16-bit document, Edit › Clear left full tiles of transparent pixels behind instead of removing them, so the layer kept its memory and its bounds.
- **Root Cause**: Erasing only scales alpha, as the 8-bit eraser does. A transparent 16-bit pixel that keeps an RGB sample that isn't a multiple of 257 has no exact 8-bit equivalent, so `deepTile` keeps the tile deep instead of dropping it as empty.
- **Solution / Workaround**: `applyStrokeToDeepTile` sets RGB to 0 when a pixel's alpha reaches 0 (the colour of a fully transparent pixel is invisible). The tile then becomes all zeros, which `deepTile` turns into no tile.
