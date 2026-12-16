# [demo] `vite build` Does Not Typecheck the Demo

- **Issue / Symptom**: `pnpm --filter demo build` passed while the demo passed an options object where `createGradientToolProvider` expects a controller, so every gradient tool failed at runtime.
- **Root Cause**: Vite strips types without checking them. Only `pnpm typecheck` (run in CI) checks the demo, and it also runs `svelte-check` on the Svelte package.
- **Solution / Workaround**: Run `pnpm typecheck` before pushing, as well as `pnpm build`, `pnpm test` and the demo build.
