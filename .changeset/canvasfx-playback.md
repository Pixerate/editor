---
"@pixerate/editor": patch
"@pixerate/editor-react": patch
---

Agent playback now acts out the canvas effect tools (#521): `createCanvasEffectsToolProvider` plays on the `canvas` surface (new `playbackSurface` option), so a `canvasfx__apply_effect` / `update_effect` / `remove_effect` call glides the agent's cursor to the node in `target` and clicks it (`planCanvasEffectToolPlayback`), as the other canvas tools do. Before, the effect tools' namespace matched no attached surface and played nowhere. React's `useCanvasEffectsTools` passes `playbackSurface` through.
