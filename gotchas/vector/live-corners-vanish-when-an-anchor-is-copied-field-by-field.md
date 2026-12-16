# [core/vector] Live Corners Vanish When an Anchor Is Copied Field by Field

- **Issue / Symptom**: A rounded corner turns sharp after moving, scaling, reversing or pasting a path, with no error.
- **Root Cause**: The radius lives on the anchor (`anchor.corner`), and several helpers build anchor copies by hand (`{ x, y, in, out, type }`), so any copy that lists the fields drops it.
- **Solution / Workaround**: Copy anchors with `cloneAnchor`, or add `...(a.corner ? { corner: { ...a.corner } } : {})` to hand-built copies (`bakeIntoGeometry`, `reverseSubpath`, `curvatureMoveAnchor`, `subpathsIn` do). Tests in `vector-corners-strokes.test.ts` move, scale, rotate and paste a rounded path.
