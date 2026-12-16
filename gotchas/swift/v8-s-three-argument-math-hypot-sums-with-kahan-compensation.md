# [swift] V8's Three-Argument `Math.hypot` Sums with Kahan Compensation
- **Issue / Symptom**: Metallic paper and impasto lighting could be one level off where `Math.hypot(x, y, z)` was ported as `sqrt(x² + y² + z²)`.
- **Root Cause**: V8's `Math.hypot` builtin divides by the largest argument and adds the squares with Kahan summation; with two arguments the compensation is always zero, so only the three-argument form differs.
- **Solution / Workaround**: Use `JS.hypot(x, y, z)` (`PixerateRaster`), which does the same; `testThreeArgumentHypot` pins it against Node.
