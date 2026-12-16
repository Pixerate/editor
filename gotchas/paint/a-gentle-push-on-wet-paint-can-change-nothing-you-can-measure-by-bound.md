# [core/paint] A Gentle Push on Wet Paint Can Change Nothing You Can Measure by Bounds (#962)

- **Issue / Symptom**: A test that compared `wetBounds` with and without a terrain (a basin at depth 1) found them identical, as if the terrain did nothing, while a linear current of similar strength moved the bottom edge.
- **Root Cause**: The water front is pinned (`pinT + rough·h`) until the push beats it, and a basin pulls *inward*: it gathers the wash, so the bounds don't grow, only the wet area shrinks. Pushes near `FLOW_ACCEL` (0.01 cells/step²) sit close to the pinning threshold.
- **Solution / Workaround**: Measure the effect the field should have (`wetCells` falls in a basin and rises on a dome) rather than a bounding box, and sample the lane's flow closure (`world.lanes[i].flow(x, y)`) to confirm the field is installed before blaming the physics.
