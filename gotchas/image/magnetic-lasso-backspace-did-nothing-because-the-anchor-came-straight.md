# [core/image-editor/selection] Magnetic Lasso: Backspace Did Nothing Because the Anchor Came Straight Back

- **Issue / Symptom**: With the Magnetic Lasso, Backspace removed the last anchor, but the anchor count didn't drop: a new anchor appeared in the same place.
- **Root Cause**: After removing the anchor, the gesture rebuilt the live path to the pointer, and that rebuild places anchors every `frequency` px. The pointer was still far from the previous anchor, so it placed one again at once.
- **Solution / Workaround**: `followEdges(point, false)` rebuilds the live path without placing anchors. Anchors are only placed again once the pointer moves. Use the same flag for any other rebuild that isn't caused by pointer movement.
