---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Open and save Excel workbooks (#571). `importXlsxWorkbook` / `importXlsxIntoSpreadsheet` read every sheet's values, formulas (shared and array formulas, `_xlfn.` functions), number formats and dates, cell styles (theme and indexed colours, fills, borders, alignment, wrap), merges, defined names, column widths, row heights, hidden rows and columns and frozen panes, as one undo step, with a `dropped` report of everything left out (conditional formatting, data validation, charts, comments, tables, ...) and of formulas that fail here but had a value in Excel. `exportXlsxWorkbook` / `exportSpreadsheetToXlsx` write the same set with cached values, array ranges and `fullCalcOnLoad`. `.xlsx` is registered with the spreadsheet import adapters. Agents get `createSpreadsheetFileToolProvider` (`list_open_files`, `import_xlsx_file`, `export_xlsx_file`); `SpreadsheetController.getSheetSpills` lists a sheet's dynamic arrays with their values. React `useSpreadsheetEditor` and Svelte `createReactiveSpreadsheet` gain `importXlsx` and `exportXlsx`.
