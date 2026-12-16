# [chart-maps] Douglas–Peucker Erases Islands Stored as One Closed Arc

- **Issue / Symptom**: Building the Europe map dropped the outlines of Iceland, Malta, the Faroes and Åland (they came out empty and were drawn as markers), though they are far larger than the simplification tolerance.
- **Root Cause**: In TopoJSON an island is often a single arc that starts and ends at the same point. Douglas–Peucker measures each point's distance to the line between the arc's ends; with both ends at one point that line has length 0, the cross-product distance is 0 for every point, and the whole ring collapses to its endpoints.
- **Solution / Workaround**: When an arc's ends coincide, measure from that point instead (`scripts/build-europe-chart-map.mjs`). Simplify per arc (not per ring) so neighbouring countries keep identical borders, and check the script's "no outline left" warnings: only Vatican City should be a marker.
