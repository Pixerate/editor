# [react/svelte vector] Wheel Zoom Needs a Non-Passive Native Listener

- **Issue / Symptom**: Ctrl/Cmd+wheel over the vector canvas zoomed the whole browser page (or scrolled it) instead of the drawing, and `preventDefault()` logged "Unable to preventDefault inside passive event listener".
- **Root Cause**: React registers `onWheel` as a passive listener, and browsers treat wheel listeners on the document as passive by default, so they cannot cancel scrolling or pinch-zoom.
- **Solution / Workaround**: Attach the wheel handler in an effect with `element.addEventListener('wheel', handler, { passive: false })` (React `useEffect`, Svelte `$effect`) and call `preventDefault()` there.
