# [core/paint] A Smudge Must Pick Up What Was Under It, Not What It Just Laid

- **Issue / Symptom**: Smudge strokes dragged paint across the whole canvas whatever `length` was set to.
- **Root Cause**: The finger's patch was refreshed from the pixels after the dab had covered them with the patch itself, so the patch kept picking up its own paint and never faded.
- **Solution / Workaround**: `SmudgeTip.dab` reads each pixel before writing it. It lays the patch over that pixel and refreshes the patch from that original pixel by `1 − length`. A short `length` now fades within a few dabs, and the test checks that reach grows with `length`.
