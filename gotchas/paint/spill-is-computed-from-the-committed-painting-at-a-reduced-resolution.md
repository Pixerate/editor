# [core/paint-editor] Spill Is Computed From the Committed Painting, at a Reduced Resolution

- **Issue / Symptom**: Spill (light blurred onto its surroundings) is a wide blur: redrawing it from the live stroke surface on every frame of a stroke would stall drawing on large canvases.
- **Root Cause**: The stroke's live surface is a new object every frame, so any cache keyed by it misses every time.
- **Solution / Workaround**: `lightLayers` takes spill from the document's committed layer surface, so it updates when a stroke ends. `computeSpill` downsamples by `radius / 6`, blurs three box passes (≈ Gaussian, σ ≈ radius / 2) in linear light, and upsamples bilinearly. `LightCache.spill` caches on (colour surface, light surface, radius, strength). Glow is per tile and does follow the live stroke. The spill pass is an extra Linear Dodge (Add) pixel layer inserted above its layer (`insertAfter`, id `‹layer›::light`), which PSD export writes as "‹layer› light".
