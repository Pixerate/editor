# [core|swift/paint] Antimatter Multi-Layer Strokes: Quantised Fuel Coverage, Recorded Targets, and Signed OKLab Powers
- **Issue / Symptom**: Implementing antimatter paint (#682) across TypeScript and Swift exposes four subtle traps:
  1. Measuring fuel over continuous 2×2 supersampled dab coverage shifts the accumulated fuel at `scale > 1` (`renderHighRes`), causing blasts to fire at different dabs during high-res export.
  2. Replaying an antimatter stroke after layer visibility changes modifies a different set of layers unless the original target list was recorded.
  3. If the controller's light twin runs for `engine === 'antimatter'`, it overwrites the active layer's `doc.light` with a normal dab trail instead of clearing light in blast cores and drawing spark light.
  4. In Swift, inverting OKLab `a` and `b` channels (`-a`, `-b`) can push linear RGB slightly negative before clamping, and `pow(negative, 1 / 2.4)` returns `NaN` in C/Swift `pow`.
- **Root Cause**:
  1. `rasterizeDab` supersamples edges at higher resolution when `scale` increases, slightly changing continuous mean coverage across the tip footprint.
  2. Normal strokes only write to `stroke.layerId`, whereas antimatter strokes read fuel from all visible layers and write to all visible editable pixel layers.
  3. `PaintStrokeSession` normally creates a `lightTwin` dab engine whenever `init.light` is passed.
  4. IEEE 754 `pow(x, y)` for `x < 0` and non-integer `y` is `NaN`.
- **Solution / Workaround**:
  1. Quantise each pixel's coverage to 4 fixed steps (`Math.round(cov * 4) / 4`) and sample fuel on a 16×16 grid normalized to the brush tip so 1×, 2×, TS, and Swift measure identical fuel.
  2. Record `targets?: string[]` on `RecordedStroke` as the stroke's fuel layers (every visible, non-temporary pixel layer, editable or not), pass `targets` through `replay_strokes` and `replayPainting`, and on replay read fuel from exactly those layers (see the next entry).
  3. Skip `init.light`, `init.thick`, `init.film`, `init.ferro`, `init.fluor`, and `init.thermo` in `PaintStrokeSession` when `brush.engine === 'antimatter'`; `AntimatterStrokeDriver` updates `surface`, `light`, and `thick` (preserving `material` and `film`) per target layer directly.
  4. In `srgbToLinear` and `linearToSrgb`, preserve the sign with `abs(v)` before calling `pow`.
