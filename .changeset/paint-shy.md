---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Shy paint (#839): a new `shy` brush facet (`reach`, `speed`, `recover`, `afraid`) makes a stroke move away from later strokes. When a stroke's pen path (`cursor`) or its paint on the same layer (`paint`) comes within `reach`, the shy stroke's paint moves away by whole pixels in that stroke's undo step, the nearer the further, and the canvas edge holds it. With `recover` it creeps home when left alone. Presets `wallflower` and `skittish`. `paint_stroke` and `stroke_path` report `shyMoves`; new agent tools `list_shy` and `calm_shy`. React and Svelte `<ShyPanel>` and Swift `PaintShyPanel` sit in the specialty panel. Ported to Swift.
