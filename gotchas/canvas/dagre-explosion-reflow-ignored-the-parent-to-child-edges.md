# [canvas] Dagre Explosion Reflow Ignored the Parent-to-Child Edges

- **Issue / Symptom**: Exploding with `displacementStrategy: 'dagre'` barely moved downstream nodes: children landed in the same rank as the node that exploded, and nodes they connect to moved one rank instead of two.
- **Root Cause**: The coordinators built the parent-to-child edges (`connectParentToChildren`) after computing the reflow, so dagre saw the children as unconnected roots.
- **Solution / Workaround**: `computeCanvasExplosionLayout` builds the edges first and passes the child edges plus the generated parent edges to `calculateReflowDisplacement`. Both coordinators now go through it, so do not compute displacement before deciding the edges.
