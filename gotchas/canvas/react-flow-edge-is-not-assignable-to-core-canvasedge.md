# [react/canvas] React Flow `Edge` Is Not Assignable to Core `CanvasEdge`

- **Issue / Symptom**: `useCanvasExplosion<BoxNode, Edge>(...)` fails to typecheck with `Types of property 'label' are incompatible`.
- **Root Cause**: React Flow's `Edge.label` is a `ReactNode`; core's structural `CanvasEdge.label` is a string.
- **Solution / Workaround**: Pass a loose edge type parameter (`useCanvasExplosion<BoxNode, any>`), as the demo does. The coordinator only reads `id`, `source`, `target` and `style` of edges.
