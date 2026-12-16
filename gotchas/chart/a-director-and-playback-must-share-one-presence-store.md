# [react|svelte/chart|paint] A Director and Playback Must Share One Presence Store

- **Issue / Symptom**: With a `ChartDirector` (or `PaintDirector`) and agent playback both on, two agent cursors could show: the director's in the chart SVG while it dragged a value, and playback's over the inspector for the next call.
- **Root Cause**: Each kept its own `PresenceStore`, in different coordinates, so neither knew where the other's cursor was.
- **Solution / Workaround**: Pass the director's presence to the editor (`canvasProps.presence` / `presence`). The editor's playback surface then uses that same store (the shared-presence argument of `usePlaybackSurface` / `createPlaybackSurface`) in the director's coordinates: chart scene units or paint document pixels. DOM controls are mapped into those coordinates. The editor draws the one cursor layer and turns the canvas's own layer off. The tool providers mark the director's tools `playback: 'self'`.
