# [core/vector] A Perspective Plane Map Has A Horizon: Points Beyond It Come Back Mirrored

- **Issue / Symptom**: Art attached to a perspective plane far past a vanishing point came out flipped on the other side of the page.
- **Root Cause**: A projective map divides by `w = h6·x + h7·y + 1`. Where `w` passes 0 (the plane's horizon) points go to infinity, and beyond it they come back on the other side, mirrored.
- **Solution / Workaround**: `vectorPerspectiveFlatToPlane` / `vectorPerspectivePlaneToFlat` return null where `w` is not positive. `vectorPerspectiveMapPath` returns null if any sample does, and attaching refuses with a message. Grid lines are cut where `w` falls below 0.05.
