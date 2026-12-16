# [react|svelte/video-editor] Testing `<VideoPreview>` in jsdom

- **Issue / Symptom**: Preview tests log "Not implemented: HTMLCanvasElement.prototype.getContext" and "Not implemented: HTMLMediaElement's pause()" / "load()", and nothing can be asserted about drawing.
- **Root Cause**: jsdom implements neither canvas drawing nor media playback.
- **Solution / Workaround**: `VideoPreviewEngine` accepts a null context and injectable `createMedia` / `context`. In component tests, stub `HTMLCanvasElement.prototype.getContext` (null, or a recording Proxy to assert draws) and `HTMLMediaElement.prototype.pause` / `load`. In Svelte, don't put `role="img"` on the `<canvas>` (svelte-check treats canvas as interactive); an `aria-label` is enough.
