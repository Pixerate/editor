# [core/image-editor] A Selection Command Only Keeps the Recipe If It Records a Step

- **Issue / Symptom**: A new selection command (or an existing one changed to call `setSelection` differently) left the selection frozen. Its recipe vanished even though the command could be replayed.
- **Root Cause**: `setSelection` keeps or extends the recipe only when the caller passed a step through `withRecipeStep`. Without one it drops the recipe, which is the safe default for commands a recipe cannot describe. A command that calls `setSelection` directly therefore freezes the selection.
- **Solution / Workaround**: Wrap the `setSelection` (or `shapeCommand`) call in `withRecipeStep(step, …)`, with a step `replaySelectionRecipe` can reproduce from JSON alone. Add the op to `readRecipeStep` and `replaySelectionRecipe` first. Commands that depend on something a step can't hold (a brush gesture, a model, a loaded mask) should keep dropping the recipe.
