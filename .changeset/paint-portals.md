---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
'@pixerate/swift': minor
---

Portal paint (#1011): the `portal-paint` brush (`marks.kind: 'portal'`) lays no paint but makes a portal from its stroke, at most 6 per painting. With two or more, a dab, eraser, mixer, blender, smudge, particle, bristle, impasto or wet paint stroke that crosses into one portal also paints out of every other portal, turned by the difference in their angles, until the pen lifts (one hop). Exits are recorded with the stroke (`portalExits`), so undo, save, load and replay keep them. New agent tools `list_portals`, `remove_portals` and `clear_portals`; `paint_stroke` and `stroke_path` return the new `portal` or the `portalExits` a stroke opened, and `list_strokes` counts them. React and Svelte get a `PortalsPanel` in the specialty panel and portal outlines on the canvas. Ported to Swift.
