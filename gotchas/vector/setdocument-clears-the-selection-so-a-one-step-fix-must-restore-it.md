# [core/vector] `setDocument` Clears the Selection, So a One-Step Fix Must Restore It

- **Issue / Symptom**: Applying many node edits with `setDocument` (as `fix_vector_style` does) drops the user's selection, so the next `vector.setStyle` with no `ids` is refused with "Nothing is selected."
- **Root Cause**: `VectorEditorController.setDocument` is the only public way to apply many node edits as one undo step, and it resets the selection, anchors, pen and editing path as it would for a new document.
- **Solution / Workaround**: Read `getState().selection` before `setDocument(next, { label })` and `select()` it again after (ids that survive the edit stay valid). The selection is not part of history, so this adds no undo step.
