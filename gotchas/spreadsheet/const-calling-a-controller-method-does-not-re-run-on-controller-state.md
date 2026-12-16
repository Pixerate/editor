# [svelte/spreadsheet] `{@const}` Calling a Controller Method Does Not Re-run on Controller State

- **Issue / Symptom**: Turning on "Circle invalid data" drew no circles in Svelte (React re-renders everything and showed them).
- **Root Cause**: `{@const circled = sheetState.controller.isInvalidDataCircled(r, c)}` reads only non-reactive controller state, so Svelte never re-evaluates it when the document state changes.
- **Solution / Workaround**: Compute such values in a `$derived.by` that reads `sheetState.document` first (`void sheetState.document`), e.g. the set of circled cells, and look cells up in it. The conditional-format overlay is exposed the same way (`sheetState.conditionalFormatOverlay`).
