---
"@pixerate/swift": minor
---

Pattern paints in the Swift vector editor (#568, #1037): `listPatterns`, `setPattern`, `expandPattern` and Make Pattern (`makeSymbol(place: false)`) on `VectorEditorController` with the `vector.listPatterns`, `vector.makePattern`, `vector.setPattern` and `vector.expandPattern` commands; patterns draw in the render data, SVG and PDF as their symbol's motif tiled on a grid, brick or hex layout, follow transforms, round-trip through SVG (foreign `<pattern>`s import as symbols) and export to Lottie as the motif's first colour. Merged edits (`merge` keys, `endMergedEdit`) on the controller.
