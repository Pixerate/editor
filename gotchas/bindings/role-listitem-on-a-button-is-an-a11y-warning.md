# [svelte] `role="listitem"` on a `<button>` Is an a11y Warning

- **Issue / Symptom**: `svelte-check` / vite-plugin-svelte warns `a11y_no_interactive_element_to_noninteractive_role` for a list of shot buttons.
- **Root Cause**: Svelte refuses non-interactive roles on interactive elements.
- **Solution / Workaround**: Wrap the buttons in `role="group"` with an `aria-label` and leave the buttons' own role alone (React matches it for parity).
