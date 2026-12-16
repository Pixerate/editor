# [core/paint-editor] The Paint Contracts Take an Effect Provider

- **Issue / Symptom**: `paintContracts()` listed no effect tools, and bundling the fake effect provider into `@pixerate/editor/paint-editor` to fix that would ship test code to every paint host.
- **Root Cause**: `createPaintEffectsToolProvider` lists its tools only once the controller has an effect provider.
- **Solution / Workaround**: `paintContracts({ effects })` takes the provider. `scripts/export-contracts.mjs` and `tests/paint-contracts.test.ts` pass `createFakeEffectProvider()` from `effects/index.js`, so the committed `tools.json` doesn't depend on a real catalogue. Keyboard shortcuts live in `PAINT_SHORTCUTS`, which `handlePaintShortcut` dispatches from; add a key there, not in the handler, so `commands.json` stays true.
