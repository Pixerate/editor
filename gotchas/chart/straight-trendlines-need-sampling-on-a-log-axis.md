# [core/chart] Straight Trendlines Need Sampling on a Log Axis

- **Issue / Symptom**: A linear trendline vanished on a logarithmic value axis whenever one end of it went to 0 or below.
- **Root Cause**: Linear fits were drawn from two samples (the ends). On a log axis the line is a curve, and an end with no pixel (value ≤ 0 → NaN) was dropped, leaving one point and no path.
- **Solution / Workaround**: `drawTrendlines` samples linear fits like the others (200 steps) when either axis is logarithmic and drops samples with non-finite pixels. Value → pixel on log axes goes through `chartScaleToPixel`, which returns NaN for values ≤ 0; `ScaleInfo.px` clamps those to the lower end instead, so bars and area baselines still start at the bottom.
