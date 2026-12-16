# [core/three] A Camera Looking Along +z Sees +x on Its Left, Which Mirrors a Chart

- **Issue / Symptom**: The first 3-D chart drew its categories right to left (Q4 … Q1) with the value labels on the right.
- **Root Cause**: The chart layout's z runs back into the picture (the back wall at the largest z), so the camera sat at negative z looking along +z. three.js is right-handed: looking along +z, +x points to the camera's left.
- **Solution / Workaround**: `createChart3dScene` puts the chart in a group with `scale.z = -1` and looks along -z from the +z side; positions taken from the layout (camera fit, overlay labels) go through `world(x, y, z)`, which negates z. three.js flips the face winding of a negatively scaled object itself, so lighting is unaffected. `tests/chart-3d.test.ts` checks the categories run left to right.
