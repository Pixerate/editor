# [swift/vector-ui] `getVectorSceneRenderData` Throws for the Whole Drawing When One Layer Can't Be Drawn Yet

- **Issue / Symptom**: One line with an arrowhead (or an aligned / profiled stroke, a brushstroke, a lens, an opacity mask) made the Swift canvas blank.
- **Root Cause**: The Swift render data throws `VectorNotPorted` (#624) instead of skipping the node, so the scene for the whole document fails.
- **Solution / Workaround**: `VectorEditorModel.scene` falls back to rendering each top-level layer on its own, keeps those that render, and reports the rest in `scene.issue` (shown over the canvas). Remove the fallback once the render data draws every node.
