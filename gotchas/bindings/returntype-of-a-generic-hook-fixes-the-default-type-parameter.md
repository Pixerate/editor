# [react/svelte] `ReturnType` of a Generic Hook Fixes the Default Type Parameter

- **Issue / Symptom**: The demo's `useCanvasAnimation<DemoNode>(…)` result could not be passed to `<AnimationTimeline animation>`: "Two different types with this name exist, but they are unrelated."
- **Root Cause**: `type CanvasAnimation = ReturnType<typeof useCanvasAnimation>` instantiates the hook with `TNode = CanvasNode`. Methods taking or returning `TNode[]` make the result invariant in `TNode`.
- **Solution / Workaround**: Make the alias generic (`CanvasAnimation<TNode> = ReturnType<typeof useCanvasAnimation<TNode>>`, likewise `SvelteCanvasAnimation<TNode>`), and have components accept `CanvasAnimation<any>`.
