---
'@pixerate/editor': minor
'@pixerate/swift': minor
---

Surface deposit rules (#964): `set_surface` takes `deposit: { pattern, low, scale, angle, repel, bead, seed }`, how the ground takes dry mark strokes. A multiplier map (`noise` patches, `bands` or `rings`) keeps from `low` to all of each stroke's paint, and `repel` beads paint thinner than that share of full strength into droplets and lifts it between them. The rule is applied when a stroke is committed and recorded with it (`RecordedStroke.deposit`), so replays lay the same paint on any surface. New surfaces `waxed-board` and `patchy-gesso`; surface sliders for `deposit.low`, `deposit.repel` and `deposit.scale`. Ported to Swift.
