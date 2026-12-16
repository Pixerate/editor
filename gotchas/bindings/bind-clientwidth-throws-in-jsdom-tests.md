# [svelte] `bind:clientWidth` Throws in jsdom Tests

- **Issue / Symptom**: Every Svelte test mounting `ChartCanvas` failed with `ReferenceError: ResizeObserver is not defined`.
- **Root Cause**: Svelte implements `bind:clientWidth` with `ResizeObserver`, which jsdom does not provide, and the binding runs even when the measured width is unused.
- **Solution / Workaround**: Observe the element in an `$effect` guarded by `typeof ResizeObserver === "undefined"` (as the React canvas does) and fall back to the `width` prop.
