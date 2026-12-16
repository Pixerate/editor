# [demo/page-kit] A Zero-Length Dash With Round Caps Still Draws a Dot

- **Issue / Symptom**: A braid drawn on with `stroke-dasharray` showed a row of dots where runs hadn't started yet.
- **Root Cause**: With `stroke-linecap: round` (or `square`), a dash of length 0 still paints its caps, so `stroke-dasharray: 0 L` draws a dot at the start of the path.
- **Solution / Workaround**: Hide the path (`visibility: hidden`) until its drawn length is above 0. The page kit's guide says so for model-written pages.
