---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Undead paint (#834): a new `undead` brush facet (`rise`, `fade`, `lives`) makes a stroke come back after it is erased or painted over: it seeps back through whatever covered it after `rise` simulated seconds, fainter each time, until its lives run out or it is sealed. Presets `grave-ink` and `revenant`. The painting watches its undead strokes (saved with it); undoing the erase cancels the return. New agent tools `list_undead`, `advance_undead` and `seal_undead`; `PaintEditorController.playUndead()` runs the undead clock live. React and Svelte `<UndeadPanel>` and Swift `PaintUndeadPanel` sit in the specialty panel. Ported to Swift.
