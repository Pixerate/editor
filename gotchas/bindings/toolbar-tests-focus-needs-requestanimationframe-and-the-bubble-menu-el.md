# [react|svelte/tables] Toolbar Tests: `focus()` Needs `requestAnimationFrame`, and the Bubble Menu Element Is Detached

- **Issue / Symptom**: Table commands run through the command registry failed in jsdom with "requestAnimationFrame is not defined"; `document.querySelector` could not find a `TableBubbleMenu`'s toolbar; a table store test started "inside a table" before any selection was made.
- **Root Cause**: `chain().focus()` schedules with `requestAnimationFrame`, which plain JSDOM setups don't define. TipTap's `BubbleMenuView` removes its element from the DOM until tippy shows it, so a React portal or Svelte child rendered into it is not in the document. A document that starts with a table puts the initial selection in its first cell.
- **Solution / Workaround**: Polyfill `requestAnimationFrame` in tests that focus. Find bubble menu content through `editor.view.pluginViews` (`view.element`). Move the selection out of the table before asserting the "outside" state.
