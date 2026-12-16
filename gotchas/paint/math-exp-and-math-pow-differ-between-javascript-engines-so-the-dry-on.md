# [core/paint] `Math.exp` and `Math.pow` Differ Between JavaScript Engines, So the Dry-on-Save Bake Uses Its Own

- **Issue / Symptom**: A wet painting baked in Chrome and in Safari could differ by a level on a few pixels, which breaks "the saved file is the same everywhere".
- **Root Cause**: Only `+ − × ÷` and `Math.sqrt` are correctly rounded in JavaScript; `exp`, `log`, `pow`, `sin`, `cos` come from each engine's own maths library.
- **Solution / Workaround**: `film.ts` has `dexp` / `dlog` / `dpow` built from `+ − ×` only, and the sRGB tables and the `e^(−x)` table are made with them. Paper heights are quantised to 1/65536 and dab coverage to 1/4096 before they reach the simulation, so last-bit differences in the grain generator or the dab rasterizer (which use `Math.sin`) almost never matter. Flow maps use `dsincos`.
