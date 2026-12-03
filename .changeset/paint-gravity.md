---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Gravity paint (#840): a new `gravity` brush facet (`mass`, `reach`, `sign` attract or repel, `override`) makes a stroke lay a gravity well along its path that pulls wet paint on its layer toward it, or pushes it away, as wet time runs, and can cancel the canvas tilt within its reach. Presets `gravity-well` and `antigravity-well` (clear tips that lay only a well) and `heavy-wash`. Wells are saved with the painting and are undo steps; new agent tools `list_gravity_wells`, `update_gravity_well` and `remove_gravity_wells`, and `paint_stroke` / `stroke_path` return the well they laid. React and Svelte `<GravityPanel>` and Swift `PaintGravityPanel` sit in the specialty panel. Ported to Swift.
