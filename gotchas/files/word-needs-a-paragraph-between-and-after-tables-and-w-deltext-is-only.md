# [core/export] Word Needs a Paragraph Between and After Tables, and `w:delText` Is Only for Real Deletions

- **Issue / Symptom**: Two adjacent tables merged into one in Word; a document or cell ending in a table was reported as damaged; moved-away text showed as missing.
- **Root Cause**: Word joins consecutive `w:tbl` elements, requires every `w:tc` to end with a `w:p`, and expects a paragraph before the final `w:sectPr`. Moved-away text (`w:moveFrom`) must stay in `w:t` (ECMA-376 §17.13.5.22); only `w:del` content uses `w:delText`.
- **Solution / Workaround**: The exporter writes an empty `w:p` between adjacent tables, at the end of cells that are empty or end with a table, and after a final table (which the importer reads back as an empty paragraph), and writes `w:delText` only for deletions without a `moveId`.
