# [swift/paint] The Paint Module Keeps Its Own Copy of the Live-Shape Geometry

- **Issue / Symptom**: Reading vector masks needs `liveShapeSubpaths`, live corners and SVG path data → anchors, which `PixerateVector` already ports, but `PixeratePaint` cannot import it.
- **Root Cause**: `PixerateVector` depends on `PixeratePaint` (brushstrokes, effects, conformance), so the reverse import is a cycle.
- **Solution / Workaround**: `ImageLayers.swift` ports the parts a vector mask needs on JSON (rectangles with radii, ellipses, polygons, stars, lines with arrowheads, round corners on straight sides, `bezierToSubpaths` over `PixerateGeometry.toBezierPath`). A change to `vector/geometry.ts`, `vector/corners.ts` or `layers/shape.ts` `liveShapeSubpaths` needs both ports; `document-load-vector-layers` checks this one.
