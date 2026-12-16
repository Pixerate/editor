# [react/canvas] A History Listener Created in `useMemo` Dies Under StrictMode

- **Issue / Symptom**: `useCanvasChangeFeed` reported agent changes as `user` under `<StrictMode>`.
- **Root Cause**: StrictMode runs effect cleanups and then the effects again on the same memoised objects. Disposing the feed in a cleanup removed its `history.onCommit` listener, and the remount reused the disposed feed.
- **Solution / Workaround**: The feed is created without `history`; an effect subscribes `history.onCommit(feed.noteCommit)` and returns the unsubscribe, so the remount subscribes again. Keep subscriptions in effects, not in objects built by `useMemo` / `useRef`.
