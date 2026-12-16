# [core/vector] Snap Guides at 90° Need Exact Axis Directions

- **Issue / Symptom**: A pen point placed straight below the previous one landed at `x = -6.1e-15` instead of `0`, failing exact comparisons and leaving near-zero noise in the saved document.
- **Root Cause**: Construction guides are built from `cos` / `sin` of their angle, and `Math.cos(Math.PI / 2)` is `6.1e-17`, not 0. Projecting onto that "vertical" direction moved the point off its anchor's x by the residue times the distance.
- **Solution / Workaround**: `construction` in `vector/snap.ts` rounds direction components below `1e-12` to exactly 0, and slides compute the coordinate of the line they land on directly (`x: l.v`) instead of `at + dir * s`. Do the same for any angle-derived direction that should be axis-aligned.
