# [core/extensions] `addNodeView` Cannot Opt Out by Returning `null`

- **Issue / Symptom**: A node whose `addNodeView` returned `null` when no framework view was configured would throw when ProseMirror created the node view.
- **Root Cause**: TipTap only checks that the `addNodeView` *field* exists, then calls the factory it returns for every node; a `null` factory is called like a function.
- **Solution / Workaround**: Always return a factory. `createChartNodeView(mount, renderStatic)` mounts the framework component when there is one, and otherwise draws (and redraws on update) the same static SVG as `renderHTML`.
