# [core/page-kit] `formatChartNumber` Brings the Spreadsheet Format-Code Parser

- **Issue / Symptom**: The page kit came to 63 kB, over its 60 kB budget; about 20 kB was `spreadsheet/numfmt`.
- **Root Cause**: `formatChartNumber` handles `format.code` through `formatChartValueWithCode`, so anything that bundles it keeps the whole format-code parser, even if it never passes a code.
- **Solution / Workaround**: Bundles that only need plain number text use `formatPlainChartNumber` (`chart/number-text.ts`), which `formatChartNumber` calls for everything but codes. Check what a bundle holds with esbuild's `metafile` before adding exports to the kit.
