# [core|swift/paint] Sticker Spacing and Scatter Stop Growing at `STICKER_REACH`

- **Issue / Symptom**: Large sticker brushes (200 px) landed stickers ~140 px apart and up to ~120 px off the stroke, so they no longer traced the path.
- **Root Cause**: The spray's spacing and scatter were fractions of the sticker's diameter, so both grew without limit with the size.
- **Solution / Workaround**: Both scale with `min(diameter, STICKER_REACH)` (64 px), and `PenDabWalker.layEnd` lays a last sticker at the stroke's end. Keep any change to these in step in `paint-editor/stickers.ts` and `Stickers/Stickers.swift`: the conformance scenario `sticker-large-sizes` records the positions.
