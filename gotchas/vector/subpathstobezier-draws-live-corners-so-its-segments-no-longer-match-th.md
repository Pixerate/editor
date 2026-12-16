# [core/vector] `subpathsToBezier` Draws Live Corners, So Its Segments No Longer Match the Anchors

- **Issue / Symptom**: Code that walks the Bézier commands of a path and maps segment `i` back to anchor `i` gets the wrong segment (or one too many) on a path with corner radii.
- **Root Cause**: `subpathsToBezier` runs `expandVectorCorners`, the one place live corners are cut; a cut corner adds an anchor and trims both neighbouring segments.
- **Solution / Workaround**: Use `subpathSegment(sp, i)` / `nearestSegment` for anchor-indexed segments, or `subpathsToBezier(subpaths, { corners: false })` for the sharp outline. `expandVectorCornersOf` also returns `sources`, the stored anchor each drawn anchor came from.
