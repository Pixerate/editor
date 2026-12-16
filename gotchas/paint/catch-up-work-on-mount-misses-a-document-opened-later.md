# [core|swift/paint-editor] Catch-Up Work on Mount Misses a Document Opened Later

- **Issue / Symptom**: Biopaint `growWhileClosed` growth caught up when `PaintCanvas` mounted, but opening another document into the same mounted controller showed the culture as saved.
- **Root Cause**: The bindings ran `catchUpCultures()` once in their mount effect, keyed on the controller, which does not change when the document is replaced.
- **Solution / Workaround**: `controller.onDocumentReplaced` fires after `loadJSON` / `loadJSONAsync` / `newCanvas`; `startCultureCatchUp(controller)` catches up now and on each replace (skipping a refusal) and the bindings use it. Swift: `onDocumentReplaced` (fired by `newCanvas`; Swift paint cannot open documents yet) and `PaintEditorModel` catches up on it. Anything else per-document a host does on mount belongs on this signal too.
