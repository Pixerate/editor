# [swift] Saved Paint Documents Hash the PNG Data URL, so PNG Bytes Must Be Exact
- **Issue / Symptom**: Document comparisons failed on asset references (`pixerate-asset:<len>-<hash>`), not on pixels.
- **Root Cause**: `createEditorDocument` externalizes every inline data URL under a cyrb53 hash of the whole string, so any difference in zlib or PNG chunk bytes changes the reference, even with identical pixels.
- **Solution / Workaround**: Encode layers with `PixerateRaster`'s byte-exact `encodePng`, crop to `contentBounds` exactly as `serializeLayers` does, and hash UTF-16 code units (`hash53` in `Editor/Serialize.swift`).
