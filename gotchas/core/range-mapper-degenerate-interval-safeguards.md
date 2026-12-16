# [core/parameters] Range Mapper Degenerate Interval Safeguards

- **Issue / Symptom**: Passing identical bounds for the input range (`from: [v, v]`) to `createRangeMapper` or `mapRange` produces `NaN` or `Infinity` upon interpolation.
- **Root Cause**: The domain normalization formula $(value - inMin) / (inMax - inMin)$ results in division by zero ($0 / 0 = NaN$) when $inMin == inMax$.
- **Solution / Workaround**: Check for degenerate intervals (`inSpan === 0`). When degenerate, bypass division and return the lower target bound (`toMin`), preserving safety and avoiding cascading `NaN`s in downstream transform math.
