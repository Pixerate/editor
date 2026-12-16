# [swift] Wet Slot Stamps Say "Changed", Not "How Long Ago"
- **Issue / Symptom**: On canvases with more than `DISPLAY_TILES_PER_TICK` stale wet tiles, older tiles stopped updating while the newest kept reshading. Tiles freed between shadings kept their old pixels on screen.
- **Root Cause**: `slotStamp` counts one tile's own changes, so its values can't be compared between tiles, and the "longest unshaded" sort did exactly that. Separately, once `updateSurfaces` emitted exact rectangles, a freed tile was in no rectangle because `display` only reported tiles it reshaded.
- **Solution / Workaround**: Order shading by `shaded[tk].at`, the lane stamp when the tile was shaded. `free` records the tile in `lane.freedRects`, and `display` drains that into `changed`.
