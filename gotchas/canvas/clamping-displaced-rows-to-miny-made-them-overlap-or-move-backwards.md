# [canvas] Clamping Displaced Rows to `minY` Made Them Overlap or Move Backwards

- **Issue / Symptom**: With a floor such as `minY` below a pinned timeline header, a plain `Math.max(minY, y)` piled every row pushed past it onto the same y, and rows that started above the floor were pulled down into it.
- **Root Cause**: A per-node clamp knows nothing about the other rows or where the node started.
- **Solution / Workaround**: `calculateDirectionalDisplacement` groups moved nodes into rows (lanes in `row-lane` mode, else equal original y), stacks clamped rows `rowSpacing` apart from `minY` (`maxY` stacks upward), and never moves a node past its starting y in the other direction. Rows clamped back to their start are dropped from the result.
