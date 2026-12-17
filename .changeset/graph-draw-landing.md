---
'@pixerate/editor-svelte': patch
---

`createCanvasGraph` draws an animated node at its target when it lands. The landing reused the node object the animation had been moving, which Svelte Flow skips as unchanged, so nodes added with `animateFromPosition` could stay drawn a little short of where they were placed, unevenly spaced or overlapping, until something else replaced them.
