# [core/vector] Gestures Applied Live Must Still Report the Change When Committed

- **Issue / Symptom**: `VectorEditorController`'s `onChange` did not fire for programmatic edits (`addShape`, `align`, …) even though the document changed and undo worked.
- **Root Cause**: Edits (and drags) update `this.doc` first and are then recorded with `history.execute(command)`, whose `execute()` restores the "after" snapshot. Because that snapshot is already the current document, the restore saw no difference and skipped `onChange`.
- **Solution / Workaround**: `commit()` sets a `committing` flag around `history.execute` so `restore()` reports the document change once. Any controller that applies a change before recording it needs the same care.
