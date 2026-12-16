# [core/image-editor] A Text Annotation's `top` Baseline Is the Em Box, Not the Font's Ascent

- **Issue / Symptom**: Migrated text annotations would sit a few pixels off if their first baseline were placed by the font's ascent.
- **Root Cause**: The old renderer drew with `textBaseline = 'top'`, which is the top of the em square. Fonts' ascent (`fontBoundingBoxAscent`) differs from the em box.
- **Solution / Workaround**: Migrated type layers use `frame: { kind: 'point', origin: 'top' }`: the first baseline is one ascent below the origin, and the Canvas 2D shaper's `metrics` report `emHeightAscent` (falling back to the font box). `tests/image-type-tools.test.ts` checks that the new drawing calls match the old ones. Canvas also turned every whitespace character into a space, so migration replaces line breaks with spaces.
