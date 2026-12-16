# [svelte] A Local Named `state` Breaks `$state` Runes in the Same Component

- **Issue / Symptom**: `svelte-check` reports "Cannot use 'state' as a store. 'state' needs to be an object with a subscribe method" on every `$state(...)` call in a component, although the runes work at runtime and in tests.
- **Root Cause**: In a component with a top-level variable `state`, Svelte reads `$state` as a store auto-subscription to that variable instead of as the rune.
- **Solution / Workaround**: Don't name a component-level variable `state` in a component that uses `$state`. The animation-editor panels call the controller snapshot `editor` (`const editor = $derived(view.current)`). Older components that never use the rune, such as `ShotTimeline.svelte`, can keep `state`.
