# Surface magnetism must re-sync when magnets change, not only when the surface does (#963)
- **Issue / Symptom**: With a `lodestone-board` surface, wet paint ignores a magnet added with `add_magnet` (or still feels one that was removed or undone).
- **Root Cause**: The pull on ordinary wet paint is a flow field built from the document's magnets, and the wet layers keep the field they were given.
- **Solution / Workaround**: `syncSurfaceWet()` (Swift `syncSurfaceTilt()`) passes the surface's magnetism together with the current `doc.magnets` on every emit; `setSurfaceMagnets` compares both and rebuilds the lanes' flow only when either changed.
