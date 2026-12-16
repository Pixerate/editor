# [core/raster] Chiselled Bevels Streak When Distances Go to Pixel Centres

- **Issue / Symptom**: Chisel Hard and Soft bevels and embosses on round shapes showed radial streaks, worst on the outside half of an emboss.
- **Root Cause**: The exact distance transform measures to the nearest covered pixel's centre. Its gradient jumps at the Voronoi cell borders of those centres, and the chisel lights the height map by its gradient, so every border shows as a streak. Placing the edge by coverage (`d - (a - 0.5)`) moves each cell but keeps the borders.
- **Solution / Workaround**: `edgeDistances` measures to the straight edge through the nearest edge pixel: its normal is the coverage gradient (Sobel) there, and its position is the pixel's coverage. Smooth bevels blur the shape and do not need this. Photocraft solves it with a fuller sharp-edge refinement that was not ported.
