---
"@pixerate/editor": patch
---

The `pixerate-paint-from-reference` skill blends: forms whose colours melt (glossy, rounded or dripping ones, gradients, skies) keep their strokes on one layer and get a blending pass after their body pass (`blender` back and forth across the colour borders; `smudge` / `wet-smudge` at about 0.45 strength for streaks; or wet into wet, or a Mixer Brush), with a quality-bar line, a decision-table row, a pitfall and a new eval (`blend-where-colours-melt`) that checks the colours melt at the seam.
