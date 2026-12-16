# [core/video-editor] A Renderer That Cannot Blur Must Hide the Region, Not Skip It

- **Issue / Symptom**: A canvas without `ctx.filter` (some test fakes, older Safari) drew the secret in plain view under a "sensitive" region.
- **Root Cause**: Skipping an effect the renderer cannot do is the safe default for looks, but the unsafe one for redaction.
- **Solution / Workaround**: Where blur or pixelate is unavailable, fill the region with `VIDEO_REGION_FALLBACK_FILL` (opaque `#6b7280`). Canvas pixelate draws through scratch slot 7000 with `imageSmoothingEnabled = false` (set it unconditionally: `'imageSmoothingEnabled' in ctx` is false on proxy fakes).
