# [core/image-editor] Marching Ants Flash Instead of Marching on Diagonal Edges

- **Issue / Symptom**: On a selection with diagonal or curved edges, the marching ants did not move along the edge. The whole outline flashed between black and white. Straight horizontal and vertical edges marched correctly.
- **Root Cause**: The outline was stroked as one `moveTo` / `lineTo` subpath per pixel-boundary segment. Canvas restarts the dash pattern at the start of every subpath. On a staircase each segment is one image pixel long, shorter than a dash at most zooms, so every segment was wholly dash or wholly gap, and all of them changed together as the offset moved.
- **Solution / Workaround**: Join the segments into polylines (`selectionOutlinePaths`) and stroke each as a single subpath, so the dash runs continuously along the edge. This applies to any dashed outline built from short segments.
