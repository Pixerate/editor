# [swift/chart] SVG's `opacity` Composites Fill and Stroke Together

- **Issue / Symptom**: The CoreGraphics PNG and SwiftUI canvas drew a half-transparent mark's fill and stroke each at the mark's opacity, so where the stroke overlaps the fill it was darker than in the SVG export; `#rrggbbaa` and `rgb(… / a)` alpha was ignored.
- **Root Cause**: The SVG writer sets `opacity` on the element, which renders fill and stroke into one group and fades the group. `parseChartColor` deliberately drops alpha (it compares colours).
- **Solution / Workaround**: Both renderers draw a mark with opacity < 1 into a transparency layer (`beginTransparencyLayer` / `GraphicsContext.drawLayer`) composited at that opacity (`chartMarkGroupOpacity`), and `parseChartRGBA` reads `#rgba`, `#rrggbbaa` and `rgb()` alpha.
