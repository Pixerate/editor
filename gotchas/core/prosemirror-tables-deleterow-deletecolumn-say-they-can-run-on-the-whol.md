# [core/tables] prosemirror-tables `deleteRow` / `deleteColumn` Say They Can Run on the Whole Table

- **Issue / Symptom**: `editor.can().deleteRow()` returned `true` in a one-row table, so the toolbar enabled "Delete row", but running it did nothing (`runTableAction` returned `false`, the command registry reported a failure).
- **Root Cause**: prosemirror-tables only checks "the selection covers every row/column" inside its `if (dispatch)` branch, so a dry run (`can()`, no `dispatch`) never sees it. `mergeCells` / `splitCell` / `goToNextCell` do check without dispatching.
- **Solution / Workaround**: `getTableActionState` checks `selectedRect(state)` itself for `deleteRow` / `deleteColumn` and returns "These are all the rows: delete the table instead." Don't trust `can()` alone for prosemirror-tables commands; test enablement by running the action, not only by asking.
