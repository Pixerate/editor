# [core/vector] Width Profiles Must Follow Path Reversal and Mirroring

- **Issue / Symptom**: After Reverse Path or a flip, a one-sided or tapered stroke moved to the other end or the other side.
- **Root Cause**: Profile positions are fractions along the path and sides are relative to its direction; reversing changes both, mirroring swaps left and right.
- **Solution / Workaround**: `reversePaths` applies `reverseWidthProfile` (t → 1 − t, sides swapped) and `bakeIntoGeometry` applies `mirrorWidthProfile` when the matrix has a negative determinant.
