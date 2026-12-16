# [core|swift/paint] A Twin That Paints on an Empty Channel Must Keep the Tiles It Never Reached

- **Issue / Symptom**: Several thermochromic (TypeScript) or photochromic / hydrochromic (both engines) strokes on one layer: only the latest reacted to heat, sun or water, plus any earlier stroke sharing its 256 px tiles.
- **Root Cause**: Inks with their own colour paint their twin on an empty channel (`emptyThermo()` / `emptyChroma()`), then `finalizeThermoStroke` / `finalizeChromaStroke` merge it into the layer's channel. The merge treated a tile missing from the twin's output as erased and deleted it, so every earlier tile this stroke didn't reach was dropped.
- **Solution / Workaround**: A tile missing from a twin that started empty is one the stroke left alone: keep the layer's tile. Test multi-stroke channels with strokes in different tiles (300+ px apart); strokes close together share tiles and hide the bug.
