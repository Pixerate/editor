---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Time paint (#829): a new `time` facet on the eraser tool (`depth` 1..50 undo steps, `pressure`) makes it a local undo. Where it passes, the layer comes back to how it was that many undo steps ago, weighted by the eraser's own coverage, in one undo step. It reaches only as far as the undo history. Presets `time-eraser` and `rewind`. `paint_stroke` and `stroke_path` report `time` (`depth`, `reached`, `before`). Wet layers and stroke layers are refused. React and Svelte `<BrushEditor>` show the time controls for erasers. Ported to Swift.
