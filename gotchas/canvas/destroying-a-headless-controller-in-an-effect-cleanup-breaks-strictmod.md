# [react/canvas] Destroying a Headless Controller in an Effect Cleanup Breaks StrictMode

- **Issue / Symptom**: In `<StrictMode>`, a hook that created a controller once (in a ref) and called `controller.destroy()` from `useEffect`'s cleanup stopped responding: the first explode did nothing.
- **Root Cause**: StrictMode runs effect cleanup and then the effect again on mount, without re-rendering, so the ref still holds the destroyed controller.
- **Solution / Workaround**: `useCanvasExplosionState` only ends a running collapse in the cleanup (`finishCollapse()`, which clears the timer) and leaves the controller usable. `useSyncExternalStore` handles subscribe / unsubscribe. Use `destroy()` only where the owner really goes away (the Svelte rune calls it from its `$effect` teardown).
