# [core/vector] Deleting a Point: Passing Through It Is a Worse Fit Than the Least-Error Cubic

- **Issue / Symptom**: Healing a deleted point with a curve forced through it (figcraft's `heal_handles`) kept the point but bulged away from the old outline — on an S-curve the new curve strayed 30 units against 2.6 for a least-squares fit.
- **Root Cause**: Two cubics meeting at a point rarely equal one cubic through that point; forcing the pass-through spends the curve's two degrees of freedom on one point instead of the whole outline.
- **Solution / Workaround**: `removeAnchorKeepingShape` samples both old segments and fits one cubic with the neighbours' tangents, searching (golden section) for the parameter where it passes the joint. `removeRedundantPoints` uses the same search: plain chord-length parameters with Newton steps could not get under 0.05 units even for two exact halves of one cubic.
