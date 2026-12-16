# [color/gradient] Entry Isolation: Color Module Must Never Import Gradient Module

- **Issue / Symptom**: `tests/entry-isolation.test.ts` fails when `@pixerate/editor/color` imports from `@pixerate/editor/gradient`.
- **Root Cause**: Architectural layering requires `@pixerate/editor/color` to be a lightweight foundation (color models, conversions, contrast) usable independently by charts, animations, tokens, and canvases without bundling gradient controller or parser trees.
- **Solution / Workaround**: The dependency graph is strictly one-way: `gradient` imports from `color`, never `color` from `gradient`. Enforce via `tests/entry-isolation.test.ts`.
