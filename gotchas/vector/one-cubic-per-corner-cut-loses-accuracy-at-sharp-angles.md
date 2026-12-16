# [core/vector] One Cubic per Corner Cut Loses Accuracy at Sharp Angles

- **Issue / Symptom**: The round cut of a very acute corner (a star's tip) is visibly not quite circular when zoomed far in.
- **Root Cause**: A cubic arc's radial error grows with roughly the sixth power of the angle it turns through: about 0.03 % of the radius for a 90° turn, about 0.6 % for the 150° turn of a 30° corner.
- **Solution / Workaround**: Acceptable for drawing (figcraft does the same); the tests assert < 1 % at 30°. If an exact arc ever matters, split cuts turning more than 90° into two cubics in `cutCorner`.
