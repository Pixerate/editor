# [core/geom] Connector Lengths Are Exact; pathops Measures Their Arcs as Cubics

- **Issue / Symptom**: `bezierPathLength(elbow(...).d)` differs from `elbow(...).length` by a few thousandths of a px per corner, and a dash or trim driven by one drifts slightly from one driven by the other.
- **Root Cause**: Connectors (`geom/connectors.ts`) return quarter-circle corners with the exact length πr/2. pathops reads the `A` commands in `d` through `arcToCubics`, and a cubic quarter circle is about 0.03 % longer.
- **Solution / Workaround**: Drive draw-on (`stroke-dasharray`, `pathLength`) from the connector's own `length` when you draw its `d`; use pathops lengths only together with pathops trimming (`trimSegments`) on the same converted path. Don't mix the two in one animation.
