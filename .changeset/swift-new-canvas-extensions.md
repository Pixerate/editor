---
"@pixerate/swift": patch
---

Swift paint: a new canvas no longer carries the unknown top-level fields of the document that was open before it. `newCanvas` now clears the kept `extensions`, as the TypeScript `newCanvas` does, so saving the new painting does not write the old document's fields into it.
