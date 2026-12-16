# [react/persistence] Destroying an `EditorDocument` in an Effect Cleanup Breaks StrictMode

- **Issue / Symptom**: Under `<React.StrictMode>`, `useMermaidDiagram().editorDocument` stopped counting changes after mount, so autosave never wrote a snapshot.
- **Root Cause**: StrictMode runs every effect's cleanup once and then runs the effect again, but keeps `useMemo` values. A cleanup that disconnects the document from its controller leaves the memoised document disconnected for good.
- **Solution / Workaround**: `EditorDocument.destroy()` only disconnects; the next `subscribe()` or `revision()` reconnects, and the reconnect counts as one revision, because changes in the gap were not seen. Bindings call `destroy()` in their cleanup and need nothing else.
