# [Core/Video] Video opacity is not clamped: keep springs off fades

- **Issue / Symptom**: A spring on a clip entrance made the picture flash brighter than full opacity (and, on an exit, go negative) before settling.
- **Root Cause**: `videoValueAt` returns a spring's overshoot as is, and frame evaluation multiplies it into the layer's opacity without clamping. Under-damped springs pass 1.
- **Solution / Workaround**: An animation's `ease` drives only its movement (x, y, scale); the fade keeps the effect's own curve. On `fade`, whose only movement is opacity, the parser refuses springs. Do the same for any new eased property whose range is bounded.
