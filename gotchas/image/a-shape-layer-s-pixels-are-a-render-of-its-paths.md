# [core/image-editor] A Shape Layer's Pixels Are a Render of Its Paths

- **Issue / Symptom**: Changing a shape layer's `components`, `fill` or `stroke` with a plain object spread left it showing the old pixels; painting into its `surface` was thrown away by the next edit.
- **Root Cause**: `ShapeLayer.surface` is a cache rendered from the paths (document space, offset 0, clipped to the canvas grown by 512 px), so the compositor, effects, masks, thumbnails and PSD export treat it like a pixel layer (`isPixelLike`). Nothing re-renders it implicitly.
- **Solution / Workaround**: Change shapes through `updateShapeLayer`, `rerenderShape`, `offsetShape` or `transformShapeComponents` + `renderShape` (`layers/shape.ts`), which render again. Painting `pixels` on a shape is refused; `rasterize_layer` makes it a pixel layer. Moves and Free Transform map the paths, never the pixels.
