# [react/paint-editor] `usePaintChangeFeed` Creates Its Feed in the Effect

- **Issue / Symptom**: Under StrictMode, the change feed stopped reporting anything after mount.
- **Root Cause**: A feed made in `useMemo` subscribes to the controller once. StrictMode runs the unmount cleanup (`dispose`) and remounts, which reuses the disposed feed.
- **Solution / Workaround**: Create the feed inside the effect, dispose it in that effect's cleanup, and keep it in state, so each mount has a live one. `feed` is `null` until mounted.
