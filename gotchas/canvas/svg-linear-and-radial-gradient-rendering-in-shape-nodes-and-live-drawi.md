# [canvas/gradients] SVG Linear and Radial Gradient Rendering in Shape Nodes and Live Drawing Layers

- **Issue / Symptom**: Setting `fill` or `stroke` to a gradient definition (linear or radial) renders black or transparent if directly assigned to `fill` or `stroke` attributes in SVG.
- **Root Cause**: Unlike HTML/CSS background values, SVG `<path>` and `<rect>` elements do not accept raw CSS gradient functions in `fill` or `stroke`. They require `<defs>` containing `<linearGradient id="...">` or `<radialGradient id="...">` and reference them via `url(#id)`.
- **Solution / Workaround**:
  1. Add gradient models (`CanvasLinearGradient`, `CanvasRadialGradient`, `CanvasGradientDef`), parser (`parseCssGradient`), and SVG descriptor generator (`gradientToSvgDef`) in `@pixerate/editor`.
  2. In `getShapeRenderData`, resolve gradient fills and strokes to deterministic def IDs (`shape-fill-${id}`, `shape-stroke-${id}`) and output `fillGradient` / `strokeGradient` defs.
  3. In `ShapeNode` (React and Svelte), render `<defs>` with `<linearGradient>` / `<radialGradient>` before rendering shape paths.
  4. In `CanvasDrawLayer` (React and Svelte), resolve the active live stroke gradient to an inline `<defs>` definition (`draw-active-stroke-gradient`) so user strokes render with gradients live during dragging.
