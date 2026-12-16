# [react|svelte] Binding Tests Use the Built Core: Rebuild It After Changing Core State

- **Issue / Symptom**: After adding a field to `VectorOverlayRenderData`, every React and Svelte vector test failed with `Cannot read properties of undefined (reading 'map')`, including tests that never touched the new feature.
- **Root Cause**: The bindings import `@pixerate/editor/vector`, which resolves to `packages/core/dist`; the canvases read the new field from a stale build that does not produce it.
- **Solution / Workaround**: Run `pnpm --filter @pixerate/editor build` (or `pnpm build`) before running binding tests after core changes.
