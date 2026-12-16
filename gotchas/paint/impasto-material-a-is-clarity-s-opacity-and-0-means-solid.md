# [core/paint-editor] Impasto Material A Is Clarity's Opacity, and 0 Means Solid

- **Issue / Symptom**: Glassy thick paint needed a per-pixel clarity, and older documents already had material A = 255 everywhere impasto painted (A was written but never read).
- **Root Cause**: The material map's B and A channels were unused, but A was not zero.
- **Solution / Workaround**: B is the light rim (0..255) and A is opacity for clarity: `255 - clarity × 254`, so 255 is solid and 1 the clearest. A = 0 is "no impasto material" and also reads as solid. Clarity is drawn in `LightCache.glow` as alpha × (1 − clarity × facing), with facing from the height slope. Heights on one layer combine by maximum, so crossing beads fuse: paint one loop per layer for glassy crossings.
