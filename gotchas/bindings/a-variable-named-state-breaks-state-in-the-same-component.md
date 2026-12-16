# [svelte] A Variable Named `state` Breaks `$state` in the Same Component

- **Issue / Symptom**: `let state = $state.raw(...)` in `ChartPresenceLayer.svelte` failed svelte-check with "Block-scoped variable '$state' used before its declaration" and "Cannot use 'state' as a store".
- **Root Cause**: In a component, `$name` means "subscribe to the store `name`". With a local variable called `state`, the compiler reads `$state` as a store subscription to it, not as the rune.
- **Solution / Workaround**: Never name a component variable `state` (or `derived`, `effect`, `props`). Use `current`, `view` or similar.
