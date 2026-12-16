# [core/vector] A Controller That Follows a Shared Library Must Survive `destroy()`

- **Issue / Symptom**: Unsubscribing from the brush library in `VectorEditorController.destroy()` left a controller that React StrictMode reuses (mount, unmount, mount) without saved brushes.
- **Root Cause**: `destroy()` is documented as reversible: a later `subscribe` reconnects. A library subscription made in the constructor isn't remade.
- **Solution / Workaround**: The library snapshot (`snapshotBrushLibrary`) stays subscribed for the controller's life. It only re-reads the library, so it is cheap. Read saved brushes synchronously from the snapshot, and await `whenBrushesLoaded()` before using a brush saved elsewhere.
