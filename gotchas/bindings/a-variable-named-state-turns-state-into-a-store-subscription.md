# [svelte] A Variable Named `state` Turns `$state(...)` Into a Store Subscription

- **Issue / Symptom**: `svelte-check` reports `Block-scoped variable '$state' used before its declaration` and `Cannot use 'state' as a store` in a component that declares `let state = $state.raw(...)` (for example a `ParametersState` snapshot).
- **Root Cause**: In a `.svelte` file, `$name` means "subscribe to the store `name`" whenever a variable called `name` is in scope. Declaring `state` makes the compiler read `$state` as a store reference instead of the rune.
- **Solution / Workaround**: Never name a component-level variable `state` (or `derived`, `effect`, `props`). The parameters panel keeps its snapshot in `view`. Props named `state` are fine only in components that use no `$state` rune.
