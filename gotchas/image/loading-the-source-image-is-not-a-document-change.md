# [core/image-editor] Loading the Source Image Is Not a Document Change

- **Issue / Symptom**: Opening the Image tab marked the document as changed, so every reload offered to "restore unsaved changes" nobody made.
- **Root Cause**: `loadImage` replaces the source image, and an early `documentRevision` counted it like an edit. The source is the host's (`sourceUrl`) and is not saved in the document.
- **Solution / Workaround**: `documentRevision` counts history steps, undo, redo and stroke frames (`notify(strokeRects)`), not `loadImage` or view changes. Any change that is not saved in `toJSON()` must not bump a document revision.
