# A rounded pixel move can be `-0`, and a no-op eraser commits nothing

- **Issue / Symptom**: While adding shy paint (#839), a retreat straight down came back as `moved: { x: -0, y: 6 }`, and `toEqual({ x: 0, … })` failed. Separately, a test eraser stroke drawn through empty canvas next to a shy stroke didn't move it.
- **Root Cause**: `Math.round(-0.3)` is `-0`, and Vitest's `toEqual` tells `-0` and `0` apart. An eraser that changes no pixels records no stroke, so `commit` never runs and commit hooks (`withShy`, `withUndead`) never see it.
- **Solution / Workaround**: Add `|| 0` to rounded values that are compared or saved. In Swift, use `JS.round` (it copies `Math.round`, `-0` included) and `JS.hypot` for any value the conformance scenarios compare. In tests, run tools that only act on paint across paint that is there.
