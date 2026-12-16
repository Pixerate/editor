# [core/rich-text] Opening a Rich Text Document Must Rebuild the Editor State to Drop Undo History

- **Issue / Symptom**: After restoring a recovered document (or opening a saved one), pressing Undo brought back the document that was there before the restore.
- **Root Cause**: `editor.commands.setContent` is an ordinary transaction, so the history plugin records it. TipTap 2 has no command that clears the undo history.
- **Solution / Workaround**: `createRichTextEditorDocument` applies `setContent(doc, true)` (so `update` listeners and the UI hear about it), then, for `history: "reset"`, swaps in `EditorState.create({ doc: editor.state.doc, plugins: editor.state.plugins })` with `editor.view.updateState`. Every plugin's state starts fresh from the new document, which is what opening a file means. Agent loads (`history: "record"`) skip the swap, so they stay one undo step.
