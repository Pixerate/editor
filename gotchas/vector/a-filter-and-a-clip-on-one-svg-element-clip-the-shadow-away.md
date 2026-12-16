# [core|react|svelte/vector] A Filter and a Clip on One SVG Element Clip the Shadow Away

- **Issue / Symptom**: A clip group with a drop shadow showed no shadow outside the clip, and an opacity-masked group's glow was cut to the mask.
- **Root Cause**: SVG applies an element's `filter` first, then `clip-path` / `mask`, then `opacity`. With the filter and the clip on the same `<g>`, the shadow is drawn and then clipped by the same shape that made it.
- **Solution / Workaround**: A mask group draws as two groups: the outer `<g>` carries the transform, opacity, blend mode and filter, and an inner `<g data-vector-masked>` carries `clip-path` / `mask` around the contents (`VectorRenderGroup.mask`, `VectorMaskedNodes`, `emitMaskGroup` in `svg.ts`). The filter region comes from the group's paint bounds, which include the unclipped contents, so it is big enough. Import of foreign SVG keeps the element's own filter on the inner node, which matches SVG's order.
