# [react|svelte/canvas] Streamed Nodes Lose Their Edges in React Flow

- **Issue / Symptom**: In the Mermaid streaming view, only the last edges to arrive were drawn; earlier ones vanished while nodes glided between layouts.
- **Root Cause**: Every tween frame passes new node objects. Without `measured`, React Flow treats a changed node object as unmeasured and drops its handle bounds, and edges whose handles have no bounds are not rendered.
- **Solution / Workaround**: Keep the sizes React Flow reports (`dimensions` changes in `onNodesChange`) and pass them back as `node.measured` (see `MermaidDiagramDemo.tsx`). Controlled editors that already apply `applyNodeChanges` are not affected.
