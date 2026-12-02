---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Surface UI (#966): `SURFACE_SLIDERS` (the paint UI contract's `sliders.surface`) and `surfaceSliders(surface)` give the sliders for what the current surface sets (UV light, ageing, symmetry), and `PaintEditorController.setSurfaceValue(path, value)` changes one of them as one undo step, keeping everything else the surface applied. React and Svelte add `<SurfacePanel>` (the catalog by group and those sliders), shown at the top of `<PaperPanel>`. Swift's `PaintEditorModel` adds `surface`, `setSurface`, `surfaceSliders`, `surfaceValue` and `setSurfaceValue`.
