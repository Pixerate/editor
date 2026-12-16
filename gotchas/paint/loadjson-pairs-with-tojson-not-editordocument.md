# [swift/paint] `loadJSON` Pairs With `toJSON`, Not `editorDocument()`

- **Issue / Symptom**: Opening the output of `editorDocument()` loads every layer empty.
- **Root Cause**: `editorDocument()` replaces each inline PNG with a content-addressed reference (`pixerate-asset:…`) and doesn't carry the bytes; the TS envelope gets them from its asset registry. Swift has no registry or async asset store yet.
- **Solution / Workaround**: Persist `toJSON()` (assets inline) and reopen it with `loadJSON`, or `toJSONExternal(store)` with `loadJSONAsync(_:store:)` (ported since; see the stroke data entry above).
