# [swift/paint] Sticker Drag Previews Rely on Document Identity

- **Issue / Symptom**: A sticker drag (`previewSticker`) must undo in one step from before the drag, but any other change in between must end the preview.
- **Root Cause**: `PaintDocumentState` is a class; the preview keeps `(base, shown)` and is live only while `shown === doc`, as TS compares objects. Setting `doc` normally emits a full redraw, so the preview sets it with `setDocSilently` and emits only the dirty rects.
- **Solution / Workaround**: Commit sticker changes through `commitStickers`, which commits from `previewBase() ?? doc` and clears the preview. Never copy the document between preview and drop (`doc.with { }` makes a new object and ends the preview).
