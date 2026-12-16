# [core|swift/paint] Vortex Paint New-Engine Checklist, Nearest Material Resampling, and Host Profile Marks
- **Issue / Symptom**: Adding the `vortex` brush engine (`marks.kind: 'vortex'`, #683) exposes three subtle pitfalls:
  1. Bilinearly resampling `ThickChannels.material` along with `height` and colour introduces faint glossy/metallic halos around clear pixels where `A = 0` means "no material".
  2. When a dry `vortex` brush (`engine === 'vortex'`) strokes a layer that currently holds live wet paint, the default `beginStroke` dry branch would dry and bake the wet lane before running `VortexStrokeDriver` unless routed to the wet driver.
  3. Adding `"vortex"` to `BRUSH_MARKS_KINDS` in TypeScript without also adding it to `BRUSH_MARKS_KINDS` in Swift (`Brushes/Profiles.swift`) causes `PAINT_PROFILE.accepts` to filter out vortex presets (`vortex`, `ink-vortex`, `whirlpool`, `wet-vortex`) in Swift's `list_brush_presets`.
- **Root Cause**:
  1. `ThickChannels.material` packs `(gloss, metallic, rim, 255)` with `A = 0` denoting no material rather than premultiplied opacity, so bilinear interpolation across the `A = 0` boundary fabricates intermediate material values.
  2. `PaintEditorController.beginStroke` only routes `brush.engine === 'wet'` to `WetStrokeDriver` unless `brush.engine === 'vortex' && wet.isWet(doc.activeLayerId)` is also routed with `brush.wet.tool = 'vortex'`.
  3. `PAINT_PROFILE` in both TypeScript (`brushes/types.ts`) and Swift (`Brushes/Profiles.swift`) uses `BRUSH_MARKS_KINDS` to validate preset marks compatibility.
- **Solution / Workaround**:
  1. Warp colour with premultiplied bilinear sampling (`warpTiledSurfaceRgba`), `height` and `film` with bilinear `warpTiledSurfaceChannel`, and `material` with nearest-neighbour `warpTiledSurfaceNearest`.
  2. Route `brush.engine === 'vortex'` on a wet layer (or `wet.tool === 'vortex'`) through `WetStrokeDriver`, which calls `WetWorld.swirl` at `end()` (`rewet` + per-cell velocity impulse capped at `0.1`).
  3. Keep `BRUSH_MARKS_KINDS` in sync across `packages/core/src/brushes/types.ts` and `packages/swift/Sources/PixeratePaint/Brushes/Profiles.swift`, and verify all four new-engine dispatch points (`PaintStrokeSession`, `liveStrokeRefusal`, `resolveEngine`, `renderBrushThumbnail`) plus symmetry copies (`copy.mirrorX !== copy.mirrorY` flips the vortex spin sign).
