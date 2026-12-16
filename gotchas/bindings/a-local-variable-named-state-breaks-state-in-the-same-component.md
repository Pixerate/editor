# [svelte] A Local Variable Named `state` Breaks `$state()` in the Same Component

- **Issue / Symptom**: `svelte-check` reports `Cannot use 'state' as a store. 'state' needs to be an object with a subscribe method on it` on a line like `let svg = $state();`, in a component that also has `const state = $derived(...)`.
- **Root Cause**: In Svelte, `$name` is store auto-subscription syntax. When a binding called `state` exists in the component's scope, the compiler reads `$state(...)` as "subscribe to the store `state`" instead of the `$state` rune.
- **Solution / Workaround**: Never name a component-level binding `state` (or `derived`, `effect`, `props`). The vector components call the controller snapshot `view` (`const view = $derived(store.current)`).
