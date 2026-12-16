# [core/vector] Constraints Need Anchor Ids, and Every Hand-Built Anchor Copy Must Carry Them

- **Issue / Symptom**: Constraints disappeared after ordinary edits (a move, a reverse, a shape-keeping delete of a neighbour).
- **Root Cause**: Constraints refer to anchors by `VectorAnchor.id`; code that copies anchors field by field (`mapAnchor`, `reverseSubpath`, `pathMap`'s mapper, the shape-keeping delete) dropped the new field, so the solver's purge removed constraints whose anchors it could no longer find (the same trap as live corners).
- **Solution / Workaround**: Copy anchors with `cloneAnchor`, or add `...(a.id ? { id: a.id } : {})` to hand-built copies. Ids are given lazily (only to anchors a constraint refers to), so most documents never carry them. Operations that rebuild a path from scratch (booleans, Outline Stroke, Expand) do drop them, and the constraints go with them.
