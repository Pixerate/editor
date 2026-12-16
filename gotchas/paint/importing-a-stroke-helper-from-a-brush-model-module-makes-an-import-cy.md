# Importing a stroke helper from a brush-model module makes an import cycle

- **Issue / Symptom**: While adding echo paint (#838), whole test files failed to load with `TypeError: values is not iterable` at `oneOf` in `brushes/schema.ts`, before any test ran.
- **Root Cause**: `paint-editor/brush-model.ts` imported `echo.ts`, which imported `composeAffine` from `paint-editor/strokes.ts`. `strokes.ts` imports the brush modules (`brushes`, `brushes/normalize`, `brushes/resolve`), so loading the schema pulled `strokes.ts` back in half-initialised and a list the schema reads (`BRUSH_ROTATIONS`) was still `undefined`. `tsc` does not report cycles.
- **Solution / Workaround**: Keep modules the brush model imports free of the stroke and brush modules: `echo.ts` carries its own small affine `compose`. When a facet's settings module needs geometry, copy the few lines or import from a leaf module (`paint/wet/flow`), never from `strokes.ts` or `controller.ts`.
