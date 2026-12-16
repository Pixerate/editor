# [svelte/types] `node16` Consumers Type `.svelte` Imports Through Svelte's Ambient `*.svelte` Module

- **Issue / Symptom**: Under `moduleResolution: node16`, `export type { ChartInspectorSection } from "./ChartInspector.svelte"` in `@pixerate/editor-svelte/chart` failed with "Module '\"*.svelte\"' has no exported member".
- **Root Cause**: With `bundler` resolution TypeScript finds `ChartInspector.svelte.d.ts` next to the component. With `node16` it doesn't try that file and falls back to Svelte's ambient `declare module "*.svelte"`, which has only a default export (components still type, as a generic `Component`).
- **Solution / Workaround**: Keep types that the package exports in `.ts` files (`src/chart/types.ts`), not in a component's `<script module>`, and import them into the component. `pnpm check:packages` checks every Svelte subpath under `node16`.
