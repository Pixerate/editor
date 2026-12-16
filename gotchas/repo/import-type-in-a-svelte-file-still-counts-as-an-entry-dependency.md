# [svelte/packaging] `import type` in a `.svelte` File Still Counts as an Entry Dependency

- **Issue / Symptom**: The Svelte entry-isolation test failed for `generation/index.js` with `@pixerate/editor/grammar` after `GenerationHistory.svelte` gained `import type { Template } from '@pixerate/editor/grammar'`. The React build of the same import passed.
- **Root Cause**: `svelte-package` ships `.svelte` sources as they are, so type-only imports stay in the published file (tsup erases them from React's JS).
- **Solution / Workaround**: In Svelte components, take types only from the entry's own core subpath. Derive the rest when needed (`type Template = NonNullable<RecreateOptions['templates']>[number]`).
