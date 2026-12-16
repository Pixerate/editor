# [react|svelte/vector] HTML Inside the Canvas `<svg>` Must Stop Its Events

- **Issue / Symptom**: Typing Delete in the width-point editor deleted width points, clicking it started a width drag, and copying from its inputs copied the drawing.
- **Root Cause**: The editor lives in a `<foreignObject>` inside the canvas `<svg>`, whose `pointerdown` (focus + pointer capture), `keydown`, `dblclick` and clipboard handlers see every bubbling event. `isVectorTextTarget` only covers keys typed into text fields, not buttons.
- **Solution / Workaround**: `VectorWidthPointEditor` stops propagation of pointer, double-click, key and clipboard events on its `<form>` (Svelte's delegated handlers honour `stopPropagation` too) and hands focus back to the closest `<svg>` when it closes.
