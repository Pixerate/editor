# [core/vector] A Swept Shape's Edge Bands Must All Wind The Same Way

- **Issue / Symptom**: A block shadow (`sweepPath`) came out with holes along some sides of the shape.
- **Root Cause**: The sweep puts one band (edge, edge moved, back) per flattened edge into a single `nonzero` operand. Edges facing against the sweep direction give bands that wind the other way, so where two bands overlap their windings cancel to zero.
- **Solution / Workaround**: Swap an edge's ends when the cross product of the edge and the sweep is negative, and skip edges parallel to the sweep. Every band then winds the same way and `nonzero` unites them.
