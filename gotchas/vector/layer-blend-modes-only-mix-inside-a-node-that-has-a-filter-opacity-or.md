# [core|react|svelte/vector] Layer Blend Modes Only Mix Inside a Node That Has a Filter, Opacity or Blend Mode

- **Issue / Symptom**: A fill layer set to `multiply` darkened the artwork below the shape, until the shape got a drop shadow (or node opacity below 1, or its own blend mode); then it only darkened the shape's own lower fills.
- **Root Cause**: `mix-blend-mode` blends with everything painted before it inside the nearest isolated group. SVG `filter`, `opacity < 1` and `mix-blend-mode` on the node's `<g>` each make that group isolated, so the backdrop is no longer visible to the layers inside.
- **Solution / Workaround**: This matches how Figma and Illustrator treat layer blending inside an object with effects, so it is kept and documented (skill pitfalls). Don't wrap every node in a `<g>` "to be safe": the canvases and export only emit the group (`VectorRenderPath.layers`) when the node needs layers, and put a node's blend mode and filter on that element.
