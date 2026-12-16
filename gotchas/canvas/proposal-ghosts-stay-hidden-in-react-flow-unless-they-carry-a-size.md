# [core/canvas] Proposal Ghosts Stay Hidden in React Flow Unless They Carry a Size

- **Issue / Symptom**: Ghost nodes from `useCanvasProposals().view` were in the DOM with their label but never showed (`visibility: hidden`), and their edges did not draw.
- **Root Cause**: React Flow (and Svelte Flow) hide a node until it has dimensions. In controlled mode the size arrives as a `dimensions` change through `onNodesChange`, which the host applies to its own state. Ghosts are drawn from the proposal store, not the host's state, so that change is applied to nothing and the ghost stays unmeasured.
- **Solution / Workaround**: `withGhosts` gives each ghost `measured` from the size it was placed with (`width` / `height`, else `defaultNodeSize`). The proposal's own nodes keep no `measured`, so an accepted node is measured normally. Any other overlay that renders nodes outside the host's state needs the same.
