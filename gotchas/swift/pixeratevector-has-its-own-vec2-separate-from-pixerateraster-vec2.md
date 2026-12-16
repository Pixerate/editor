# [swift] `PixerateVector` Has Its Own `Vec2`, Separate From `PixerateRaster.Vec2`

- **Issue / Symptom**: Calling a `PixerateGeometry` or `PixerateRaster` helper (such as `IsoProjector`) from the vector editor fails to compile with "cannot convert value of type 'PixerateVector.Vec2' to expected argument type 'PixerateRaster.Vec2'".
- **Root Cause**: The vector module declares its own `Vec2` (the TS `canvas/types` point) while the raster and geometry modules use `PixerateRaster.Vec2`; both are in scope in vector files, and the unqualified name means the vector one.
- **Solution / Workaround**: Write `PixerateRaster.Vec2(x:y:)` where a raster or geometry API takes a point, and convert at the boundary (`VectorAnchor(x: p.x, y: p.y)` for anchors), as `addIsoBoxes` in `ControllerTransform.swift` does.
