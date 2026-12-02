---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

`setSurface` / `set_surface` apply a whole surface as one undo step (#960): its paper with `paper` settings on top, and the UV light, ageing preview, symmetry and magnets it sets, each overridable per call. A surface owns what it sets, so switching surfaces puts what the old one set and the new one doesn't back to its default, and undo brings the UV light and symmetry back too (they are otherwise outside the history). Everything is checked before anything changes, and the applied settings are kept on the surface (`surface.settings`). The catalog gains four field surfaces: magnet slab, blacklight board, old master panel and kaleidoscope card. Swift matches.
