# [core/vector] `render.ts` and `svg.ts` Import Each Other's Module Graph

- **Issue / Symptom**: Moving a render helper that the SVG exporter needs into `render.ts` creates an import cycle (`svg.ts → render.ts → controller.ts → svg.ts`).
- **Root Cause**: `render.ts` already imports `vectorPaintToSvg` from `svg.ts`, and the controller imports `svg.ts` for `toSvg` / `loadSvg`.
- **Solution / Workaround**: Keep helpers both need in `svg.ts` (or lower: `stroke.ts`, `corners.ts`, `geometry.ts`), e.g. `vectorStrokeSvgParts` and the `VectorRenderStrokeParts` type, and import them into `render.ts`. `stroke.ts` and `corners.ts` import only path ops and types, so `geometry.ts` can use them.
