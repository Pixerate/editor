---
"@pixerate/editor": minor
"@pixerate/conformance": minor
"@pixerate/swift": minor
---

Add `trace_image_strokes`, a paint tool that traces an image, or a masked region of it, into painterly strokes and returns them unpainted, ready for `paint_strokes`. It traces the tracing image, a PNG fitted to the canvas as the tracing image is, or a layer; masks by polygons, a colour range or a lightness range; and has three modes: `flow` (strokes grown both ways along the image's direction field until the colour drifts, the mask ends or the length runs out), `fixed-angle` and `contours` (outlines, longest first). Strokes carry a pressure curve, timings and a colour from the simplified image that can be jittered, warmed or lightened. The image's analysis is cached per image, and the same seed gives the same strokes in TypeScript and Swift (`traceImageStrokes`, `traceField`, `traceStrokes`), checked by the `trace-image-strokes` scenario.

The `pixerate-paint-from-reference` workflow skill now traces each zone with `trace_image_strokes` instead of an external tracer.
