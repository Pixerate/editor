---
'@pixerate/editor-svelte': patch
---

`createCanvasGraph` no longer saves nodes mid-flight. A node added with `animateFromPosition` used to be saved at the position it starts from (and nodes still flying when another was added at the position they were passing through), so the stale position was synced and could stop the node short of its slot. Saves now wait until every animating node has landed, an animated add saves once its nodes reach their targets, and without `requestAnimationFrame` nodes go straight to their targets.
