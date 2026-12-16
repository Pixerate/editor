# [swift/paint] Pattern Relief Is Skipped by Identity, so the Field Must Know When `V` Changes

- **Issue / Symptom**: Every display sync wrote every pattern tile of every layer with relief into its height map again, wet or long dry.
- **Root Cause**: `applyReliefHeight` had no way to tell that a tile's ridges were already in the height map.
- **Solution / Workaround**: A ridge only raises the height, so writing the same `V` into the height tile the last call left changes nothing. The field keeps the height tile it last left per pattern tile (`reliefSeen`) and the tiles whose `V` changed since (`reliefChanged`), and skips a tile while neither changed; a flattened or undone height map is a different tile object, so its ridges are written again. Code inside `LivePatternField` that changes a tile must go through `setTile(_:_:vChanged:)`; assigning `tiles` from outside makes every tile stale (`didSet`).
