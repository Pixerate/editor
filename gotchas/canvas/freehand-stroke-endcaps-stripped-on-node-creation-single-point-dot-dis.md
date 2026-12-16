# [canvas/freehand] Freehand Stroke Endcaps Stripped on Node Creation & Single-Point Dot Disappearance

- **Issue / Symptom**: When drawing freehand strokes with pen or highlighter tools on the canvas, endcaps appear rounded/square during live drag preview, but become square/flat or completely disappear (for single-point clicks/dots) after releasing the mouse pointer.
- **Root Cause**: `CanvasDrawLayer` was rendering the live `<path>` with `strokeLinecap={draw.activeStroke.style.cap ?? 'round'}`. However, `strokeToShapeNode` in `@pixerate/editor` was not copying `strokeLinecap` or `strokeLinejoin` into `node.data.shape`. Additionally, `ShapeNode.tsx` (React) and `ShapeNode.svelte` (Svelte) were not passing `strokeLinecap` or `strokeLinejoin` down to the rendered `<path>`. In SVG, zero-length or micro-length paths (`M x y L x+0.01 y`) used for dots require round or square linecaps to have visible area.
- **Solution / Workaround**:
  1. In `strokeToShapeNode`, forward `strokeLinecap: stroke.style.cap ?? 'round'` and `strokeLinejoin: stroke.style.join ?? 'round'`.
  2. In `ShapeNode` (React and Svelte), bind `strokeLinecap={render.strokeLinecap}` and `strokeLinejoin={render.strokeLinejoin}` (or `stroke-linecap` / `stroke-linejoin`).
