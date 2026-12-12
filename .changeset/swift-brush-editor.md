---
'@pixerate/swift': minor
---

Swift brush editor (#1100): `PaintBrushEditor` in `PixeratePaintUI` edits every facet of the active brush, including each specialty paint, from `brushEditorSections`, `brushEditorScope` and `setBrushEditorValue`, now ported to `PixeratePaint` and checked against the TypeScript editor's fixtures. `PaintEditorController.setBrushSpec` applies a whole edited brush. The brush panel shows the editor under the brush picker.
