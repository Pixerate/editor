# [core/vector] Drive the Paint Editor's Stroke Engines from a Path with Smoothing Off
- **Issue / Symptom**: Wet and mixer vector brushstrokes cut corners and lagged behind the end of the path.
- **Root Cause**: `PaintDabStroke` and `WetStrokeDriver` smooth pen input (`PenSmoother` with `tip.smoothing` and `pressureSmoothing`), which suits a hand but not a path that is already exact data.
- **Solution / Workaround**: `brushstrokeMedia.ts` places the stroke with `tip.smoothing` and `pressureSmoothing` set to 0 (and the tip size scaled to image pixels) before handing the brush to the engines.
