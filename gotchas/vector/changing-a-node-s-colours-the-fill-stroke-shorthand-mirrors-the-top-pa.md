# [Core/Vector] Changing a node's colours: the `fill` / `stroke` shorthand mirrors the top paint layer

- **Issue / Symptom**: A colour inventory counted a stacked path's top colour twice, and changing only one side of a stacked paint does not stick.
- **Root Cause**: With a paint stack (`fills` / `strokes`), the shorthand `fill` / `stroke` is a copy of the top layer's paint, and `normalizeVectorTree(..., 'shorthand')` runs after every commit and re-syncs the two, so changing only one side does not stick.
- **Solution / Workaround**: Change the stack and the shorthand together, and visit the shorthand through what its stack's colours became (`mapVectorNodeColors` keeps a `seen` map) so each colour is counted and mapped once. Any new colour field walk should go through `mapVectorNodeColors` (and its Swift port in `Recolor.swift`).
