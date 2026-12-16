# [react|svelte/playback] A Surface That Always Defines `open` Makes Every `open` Step Wait

- **Issue / Symptom**: On surfaces without panels (the node canvas, spreadsheets, a plain element surface), every tool whose plan starts with an `open` step paused for about a third of a second before acting, and the cursor pressed on nothing.
- **Root Cause**: `AgentPlayback` skips an `open` step only when `surface.open` is undefined. `usePlaybackSurface` / `createPlaybackSurface` always built `open: (ref) => o().open?.(ref)`, so every attached surface looked able to open things, and playback glided, pressed and waited 220 ms for a no-op.
- **Solution / Workaround**: The helpers expose `open` as a getter that is undefined unless the current options have one (options are still read per step). Surfaces that wrap them pass `open` through the same way (`get open()` or `open: o.open ? … : undefined`), never as an unconditional arrow.
