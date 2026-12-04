---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Recolor artwork (#573): `vector.listColors` lists every colour a drawing uses (fills, strokes, gradient stops, mesh and freeform points, brush paint, text, lenses, frames, instance overrides, effects, filters and the background) with its nodes and roles; `vector.recolor` replaces colours everywhere as one undo step, exactly or keeping each colour's tint, lightness or hue, with an OKLab `tolerance` for near shades, skipping and reporting locked nodes; `vector.reduceColors` merges the closest colours until a given number remain. The helpers (`collectVectorColors`, `planVectorRecolor`, `recolorVectorColor`, `reduceVectorColors`, `mapVectorNodeColors`) are exported, and the Swift vector editor has the same commands.
