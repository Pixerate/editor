# [core/docx-import] Sanitized Imports Drop `<section>`, So Footnotes Need an `ol[data-type="footnotes"]` Rule

- **Issue / Symptom**: DOCX footnotes imported as footnote nodes came back as an ordinary numbered list at the end of the document.
- **Root Cause**: `sanitizeImportedHtml` strips tags outside its allowlist (keeping their content), and `section` is not on it, so the `section[data-type="footnotes"]` wrapper the `Footnotes` node parses is gone by the time the HTML reaches the editor.
- **Solution / Workaround**: The importer writes the notes as `<ol data-type="footnotes"><li data-type="footnote" data-id="docx-fn-N">`, and `Footnotes` also parses `ol[data-type="footnotes"]` (priority above `orderedList`). Editors without footnotes still get a numbered list. `notes: "list"` keeps the old `<sup>` + `<hr><ol>` output.
