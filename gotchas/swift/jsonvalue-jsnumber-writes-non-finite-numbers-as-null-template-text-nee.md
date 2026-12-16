# [swift] `JSONValue.jsNumber` Writes Non-Finite Numbers as `null`; Template Text Needs `jsString`

- **Issue / Symptom**: A NaN or infinite value reached SVG and OOXML text as `null`, where TS writes `NaN` / `Infinity`; `chartRasterSize` trapped on `Int(NaN)`; a NaN `rotate` produced `rotate(null …)` instead of no transform.
- **Root Cause**: `jsNumber` is `JSON.stringify`'s number format. `${n}` and `String(n)` are `Number.prototype.toString`, which spells out non-finite numbers; `mark.rotate ? … : undefined` treats NaN as false; `Math.min` / `Math.max` return NaN when either argument is NaN, where `Swift.min` / `Swift.max` do not.
- **Solution / Workaround**: Use `JSONValue.jsString(n)` for numbers interpolated into text (all of `PixerateChart` now does). `ChartRasterSize` holds JS numbers (`Double`), computed with NaN-propagating min/max, and `rasterizeChartScene` refuses a non-finite size with an error instead of trapping.
