---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Echo paint (#838): a new `echo` brush facet (`count`, `delay`, `decay` and a drift of `dx`, `dy`, `rotate`, `scale`) makes a stroke repeat itself as simulated time passes, each echo smaller, fainter and moved further. Presets `echo-ink` and `afterimage`. The stroke schedules its echoes on the painting's echo clock in the same undo step; new agent tools `list_echoes`, `advance_echoes` and `silence_echoes`, and `paint_stroke` / `stroke_path` return the echoes they scheduled. `PaintEditorController.playEchoes()` runs the clock live; React and Svelte `<EchoesPanel>` and Swift `PaintEchoesPanel` sit in the specialty panel. Ported to Swift.
