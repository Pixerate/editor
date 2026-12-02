---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Paint surfaces (#967, #959): a paint document can say what the painting is on beyond the paper's numbers. `PaintDocumentState.surface` names a ground (`id`, `name`, `family`, `tier`) whose ground is the paper; it is saved as the document's `surface` key, and keys a later version adds (rule settings) are kept as read. `SURFACE_LIBRARY` is the shared catalog (a grounded surface for every paper so far), grouped ordinary to strange by `SURFACE_GROUPINGS` (the paint UI contract's `surfaceGroupings`). `setSurface` puts the painting on one, its paper and the surface as one undo step; `setPaper` leaves a grounded surface and `newCanvas` without a paper keeps it. Agent tools: `list_surfaces`, `get_surface`, `set_surface`. Swift has the same model, catalog and tools.
