# [core/vector] The Solve After Every Edit Needs to Know What Was Just Edited

- **Issue / Symptom**: Dragging a constrained anchor left it short of the pointer; the solver pulled it back towards the rest.
- **Root Cause**: A minimum-norm solve moves every free parameter a little. Without weights, the dragged anchor takes its share of the correction.
- **Solution / Workaround**: The controller keeps the last solved document; `solveVectorConstraints(doc, previous)` gives every parameter that differs from it a weight of 10⁶, so edited geometry (dragged, typed by a command, undone) moves least and the dependent geometry follows. Checks that need exact positions should compare constrained quantities, not the dragged anchor's coordinates.
