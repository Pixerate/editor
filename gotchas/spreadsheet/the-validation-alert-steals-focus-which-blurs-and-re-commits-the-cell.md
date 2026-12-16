# [react|svelte/spreadsheet] The Validation Alert Steals Focus, Which Blurs (and Re-commits) the Cell Editor

- **Issue / Symptom**: After a rejected Enter, the dialog took focus, the cell input's `onBlur` called `commitEditing()` again and the alert re-opened in a loop; Enter also moved the cursor down although nothing was committed.
- **Root Cause**: The cell editor commits on blur, and the grid's Enter/Tab handler always called `moveCursor` after `commitEditing`.
- **Solution / Workaround**: While `controller.validationPrompt` is set, `commitEditing` / `commitCellInput` return `{ status: 'pending' }` without doing anything. Enter/Tab only move when the result is `committed`. The dialog backdrop calls `preventDefault()` on `mousedown` so clicks don't move focus, and after `resolveValidationPrompt` the editors refocus the cell input (retry) or the grid. Unchanged input is not validated, so blurring an untouched editor never alerts.
