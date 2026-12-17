---
"@pixerate/editor": patch
---

`set_point_light`, `clear_point_light` and `set_lighting` `emissiveCast` now describe what they light: the paper and every visible paint layer near the light, thin paint included, not only thick relief. `set_point_light` also warns that the directional light drops to about a fifth while it is on, and the paint skills say the same.
