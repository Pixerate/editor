# [core/canvas] Proposal Ghosts Get No Class in Svelte Flow

- **Issue / Symptom**: Ghosts from `createCanvasProposalState().view` rendered in Svelte Flow without the `pixerate-proposal` class, so they looked like ordinary nodes and edges.
- **Root Cause**: `withGhosts` set only `className`, which is React Flow's prop. Svelte Flow reads `class` on nodes and edges and ignores `className`.
- **Solution / Workaround**: `withGhosts` sets both `className` and `class`, each merged with the item's own value. Style ghosts with `.react-flow__node.pixerate-proposal` and `.svelte-flow__node.pixerate-proposal` (edges likewise). Anything else that hands nodes to both flow libraries should set both props.
