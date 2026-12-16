# [Core/Spreadsheet] `offsetFormulaReferences` and `mapFormulaReferences` ignore formulas without a leading `=`

- **Issue / Symptom**: Shared formulas read from `.xlsx` all repeated the first cell's references (`C3` read `=B2*2` instead of `=B3*2`).
- **Root Cause**: `mapFormulaReferences` returns its input unchanged unless it starts with `=`, and OOXML stores formulas without one.
- **Solution / Workaround**: Add the `=` before shifting and strip it after: `offsetFormulaReferences(`=${f}`, dr, dc).slice(1)`.
