# [core/import] Imported HTML Drops `data:image/svg+xml` Images

- **Issue / Symptom**: Charts imported from DOCX as SVG `<img>` tags vanished from the HTML.
- **Root Cause**: `sanitizeImportedHtml` validates `src` with markdown-it's `validateLink`, which only allows `data:image/(gif|png|jpeg|webp)`. SVG data URLs are rejected on purpose (SVG can carry script when opened directly).
- **Solution / Workaround**: The DOCX importer writes each chart as `<div data-type="chart" data-chart="{spec}">` around a caption and a data table, and returns the full spec in `DocumentImport.charts`. With the `chart` node in the schema the div becomes a live chart; without it the div is a plain wrapper and the caption and table stay. The chart node's own HTML carries its static SVG inline (the sanitizer drops it with its content on import; the spec in `data-chart` is what is parsed). Do not widen the URL allowlist for SVG.
