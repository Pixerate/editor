# [core/tools] Capture Sources Live in One Copy of the Module

- **Issue / Symptom**: A 3-D chart captured from a script came out stretched at 3×: `compositeCapture` copied the canvas's pixels instead of asking the renderer to draw again.
- **Root Cause**: `registerCaptureSource` keeps its canvases in a module-level `WeakMap`. The script imported `@pixerate/editor/tools` by a different URL than the app (Vite serves the app's copy with a `?v=` query), so it got a second copy of the module with an empty registry.
- **Solution / Workaround**: Capture through the same module instance the page uses: import `compositeCapture` from the app's own bundle, or call it from app code. A canvas without a source still captures, just at its own resolution.
