# [core/persistence] An `EditorDocument` Must Count Document Changes, Not Controller Notifications

- **Issue / Symptom**: Autosave wrote a snapshot every time the user clicked a node, and an agent comparing `revision` from two `get_<kind>_document` calls saw a change when nothing in the document had changed.
- **Root Cause**: Controllers notify their `subscribe` listeners on every state change, including selection, hover, issues and read-only flips. Passing `controller.subscribe` straight to `defineEditorDocument` counted all of them as document revisions.
- **Solution / Workaround**: An editor's `subscribe` in `defineEditorDocument({ subscribe })` must call the listener only when the saved document changed. `createDiagramEditorDocument` keeps the last `source` and skips notifications where it is unchanged. Do the same in every adapter (compare the snapshot's identity or a cheap key, not a deep copy).
