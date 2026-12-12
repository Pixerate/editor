---
"@pixerate/editor": minor
"@pixerate/conformance": minor
"@pixerate/swift": minor
---

Add `paint_strokes`, a paint tool that paints many strokes in one call as one undo step: one brush and layer, each stroke its own points and optional colour, paint and seed (up to 2000 strokes). Every stroke is checked before any is painted, it plays live with an agent director, and a tracing image that samples colours gives each stroke without a colour the picture's colour where it starts. The Swift paint editor has it too, and the `batch-strokes` scenario checks both.

Add the `pixerate-paint-from-reference` workflow skill: a loose painting from a photo or picture, with the reference as a tracing image, zones read by eye, layers in painting order, a dried wash, directional passes sent with `paint_strokes`, and accents with unusual paints.
