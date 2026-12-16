# [core/spreadsheet] Custom Validation Formulas Must See the Value Being Entered

- **Issue / Symptom**: `=COUNTIF($A$1:$A$9,A1)=1` (no duplicates) accepted a duplicate, and `=A1>10` checked the cell's old value.
- **Root Cause**: Validation runs before the input is committed, so evaluating the rule formula against the sheet reads the cell's current value.
- **Solution / Workaround**: `DataValidationSheet.evaluateFormula(formula, row, col, entered)` receives the parsed input; the controller sets a temporary `valueOverride` that `resolveCellByCoord` and `resolveRangeByCoords` return for that cell, restored in `finally`. Rule formulas (validation and conditional formatting) are written for the top-left cell of the first range and offset with `offsetFormulaReferences` for other cells, so `$` parts stay put.
