# A surface warp must not be applied again on replay (#964)
- **Issue / Symptom**: Strokes painted on a warped surface (`whirl-card`) twist twice when the document is replayed or reopened, or untwist when the surface changes.
- **Root Cause**: The warp is a pen input filter. Replays call the stroke session with recorded points, which the warp has already bent.
- **Solution / Workaround**: Compose the warp into the input filter only when `stencils !== false` (live and tool strokes); replays pass `stencils: false`. Mirror copies go through `strokeCopies()` and are recorded as the stroke's `copies`, so replay never reads the surface either.
