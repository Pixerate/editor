# [swift/paint] A Tile Cache Keyed by `ObjectIdentifier` Must Hold the Tiles It Was Keyed On

- **Issue / Symptom**: The `chromic` paint scenario passed on its own but failed in a full `swift test` run (step 8, `set_uv_light`: pixels off by up to 162), once unrelated changes elsewhere shifted the heap.
- **Root Cause**: `ChromaCache`, `ThermoCache` and `UvCache` remembered their source tiles and surfaces only by `ObjectIdentifier`. When a source tile was freed, a new tile could be allocated at the same address, and the cache returned the old shaded tile for it. TypeScript caches the tile objects themselves, which keeps them alive, so it never sees this.
- **Solution / Workaround**: Each cache entry also holds the objects it was keyed on (`keep`, `src`), so an identifier can't be reused while the entry exists. Any new identity-keyed cache must do the same: store the object, not only its `ObjectIdentifier`.
