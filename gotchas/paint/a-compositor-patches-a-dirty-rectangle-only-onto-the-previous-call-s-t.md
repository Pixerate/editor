# [core|swift/raster] A Compositor Patches a Dirty Rectangle Only Onto the Previous Call's Tile (#515)

- **Issue / Symptom**: With the paint view compositing only the tiles in view, a tile that changed while out of view (wet paint flowing, reported as small rectangles each frame) and then changed a little more once in view showed only the second change.
- **Root Cause**: `compositeTiles` `dirty` means "what changed since the last call", and a tile whose dirty part is smaller than the tile was patched onto its cached result. That holds only if the tile was composited in that last call; one left out of it may have changed anywhere since.
- **Solution / Workaround**: The patch path requires `entry.stamp === stamp - 1` (TS and Swift); any other cached tile with changed inputs is composited whole. Committed strokes report `'all'` (`takeDirty`), so the case only showed with flowing wet paint; `image-layers-compositor.test.ts` and `CompositorViewportTests` cover it at the compositor level.
