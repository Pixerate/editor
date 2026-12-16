# [core/vector] Dimensionless Constraint Rows Converge Too Loosely Over Long Segments

- **Issue / Symptom**: Two segments constrained perpendicular were 4 × 10⁻⁶ units off at their far ends while the solve reported success.
- **Root Cause**: The solver's tolerance is in document units (1e-9 of the largest coordinate), but a cross product of unit vectors is dimensionless: a residual just under the tolerance still turns into a visible offset over a 60-unit segment.
- **Solution / Workaround**: Express every row in length units: parallel / perpendicular use one unit direction and one full segment, tangent at an anchor uses the outgoing handle's length, and angle rows are radians times the segments' mean length. New residuals should follow the same rule.
