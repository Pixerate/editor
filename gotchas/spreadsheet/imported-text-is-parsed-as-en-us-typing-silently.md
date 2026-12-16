# [core/spreadsheet] Imported Text Is Parsed as en-US Typing, Silently

- **Issue / Symptom**: Cleaning a day-first export left wrong dates with no error: `02/04/2026` (2 April) was stored as `2026-02-04`, while `31/03/2026` stayed text. `1,250` from a comma-decimal export became 1250, and `007` became 7.
- **Root Cause**: `setCellValue`, `set_range` and imports run each string through `parseCellInput`, which reads input as a person in the US types it (month-first dates, comma thousands). Only `raw` keeps what came in.
- **Solution / Workaround**: Read `raw` as well as `values` when cleaning or testing imported data. Rewrite a day-first column's dates from `raw` as ISO text, and write codes that must keep their zeros with a leading `'`. Test fixtures that type data the same way get the same parsing.
