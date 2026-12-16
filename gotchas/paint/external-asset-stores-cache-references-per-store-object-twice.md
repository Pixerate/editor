# [swift/paint] External Asset Stores Cache References Per Store Object, Twice

- **Issue / Symptom**: `toJSONExternal` puts a PNG that is both a layer's pixels and an extension field's image into the store twice (under the layer id and under `ext-<fnv1a>-<length>`), then never again for that store.
- **Root Cause**: The TS core keeps two `WeakMap`s keyed by the store (`externalRefs` for layer assets in the image editor's serializer, `storedPngs` for extension PNGs), each from data URL to the store's reference.
- **Solution / Workaround**: The Swift port keeps the same two caches in `WeakObjectMap`s keyed by the store object (`PaintAssetStore` is `AnyObject`), so the number of `put` calls matches; keep one store object across saves to skip uploads.
