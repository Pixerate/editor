# [core/raster] A Mesh Warp Has No Anti-Aliased Fringe at the Source Edge

- **Issue / Symptom**: The same affine map through `warpSurface` and `transformSurface` differed by up to 255 at the result's border.
- **Root Cause**: `transformSurface` samples up to a pixel past the source rectangle, so the edge pixels are partly covered. `warpSurface` (ported from photocraft) rasterizes triangles of the forward-mapped grid and only fills pixels whose centres fall inside them.
- **Solution / Workaround**: Expected: compare the two only where both are opaque. A warp's edge is a little harder than a transform's.
