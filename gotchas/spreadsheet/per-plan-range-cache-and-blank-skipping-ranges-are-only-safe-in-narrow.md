# [core/spreadsheet] Per-Plan Range Cache and Blank-Skipping Ranges Are Only Safe in Narrow Cases

- **Issue / Symptom**: Caching a range's values for a whole recalculation, or leaving blank cells out of ranges, can return stale or wrong results.
- **Root Cause**: Formulas evaluated later in the same plan (or spills re-placed) change cells inside a cached range; `COUNTBLANK`, `COUNTIF(…,"")`, `INDEX`, `MATCH` and array results depend on blank positions.
- **Solution / Workaround**: The controller caches only ranges of 256+ cells, only while `runEvaluationPlan` runs and no `valueOverride` (validation) is set; evaluating a cell drops cached ranges covering its column, and any spill change drops the sheet's entries; hits return a copy. Blanks are skipped only for direct `Range` arguments of `SUM`, `PRODUCT`, `AVERAGE`, `COUNT`, `COUNTA`, `MIN` and `MAX` (`RangeResolveOptions.skipBlanks`, a hint resolvers may ignore). Keep document order: floating-point sums depend on it.
