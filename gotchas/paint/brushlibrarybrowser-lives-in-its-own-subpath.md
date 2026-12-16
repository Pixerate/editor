# [react/brushes] `BrushLibraryBrowser` Lives in Its Own Subpath

- **Issue / Symptom**: Using the paint editor's `BrushLibraryBrowser` in the canvas, vector or image editor would make those entries import `@pixerate/editor-react/paint-editor`, and its whole bundle with it.
- **Root Cause**: Subpath entries are bundled apart. `entry-isolation.test.ts` allows each one only its own core subpaths.
- **Solution / Workaround**: The browser and `useBrushLibrary` / `brushLibraryState` are in `@pixerate/editor-react/brushes` and `@pixerate/editor-svelte/brushes`. The paint editor re-exports the browser. Entries that draw a brush picker list `brushes` among their allowed core subpaths. Its thumbnails are pixels or an image URL, so canvas swatch data URLs work as they are.
