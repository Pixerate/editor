# [core/persistence] `migrations` Never Run on Documents Stored Without the File Envelope

- **Issue / Symptom**: A host stored a canvas as the raw `{ nodes, edges }` from `getDocument()` (e.g. in a database column), added `migrations` for an older shape, and found they never ran: the old shape reached the load checks and was refused.
- **Root Cause**: `defineEditorDocument` only knows a document's version from an `EditorDocumentFile` (`{ format, kind, formatVersion, document }`). A raw document has no version, so it is taken to be the current one and `migrations` are skipped.
- **Solution / Workaround**: Store `toEditorDocumentFile(doc)` (or `serializeEditorDocument`) so the version travels with the document. For raw documents that are already stored, pass `normalize` to `createCanvasEditorDocument` / `createCanvasDocument` / `useCanvasEditorDocument`: it runs on every load, raw or migrated, before the checks, so it can recognise and rewrite the older shape.
