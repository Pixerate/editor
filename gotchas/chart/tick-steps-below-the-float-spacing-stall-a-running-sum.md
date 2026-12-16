# [core/chart] Tick Steps Below the Float Spacing Stall a Running Sum

- **Issue / Symptom**: `niceScale(1e16, 1e16 + 4)` returned up to 1000 identical ticks, and axis labels with a 2.5 step merged (`0 | 3 | 5 | 8 | 10`).
- **Root Cause**: Ticks were built with `t += step`. Near 1e16 the float spacing is 2, so adding 1 rounds back to the same value and the loop only stops at its cap. Separately, label decimals came from the step's order of magnitude, which says 0 decimals for 2.5 and 1 for 0.25. `clean()` (`toPrecision(12)`) also flattens 1e16 + 2 to 1e16.
- **Solution / Workaround**: Compute tick `i` as `(firstIndex + i) * step`, drop neighbours that round to the same float, and only `clean` when that moves a value by less than a millionth of the step. `stepDecimals` counts the decimals of the step itself. When `hi - lo` overflows (±`Number.MAX_VALUE`), take the step from the half span and double it.
