---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Word footnotes, Word citation fields, Markdown citation import and a citation picker (#1036).

- **DOCX export** writes footnotes as Word footnotes (`w:footnoteReference` plus `word/footnotes.xml` with its separators), so Chicago-note citations land in them instead of a flattened list. `report.written` counts `footnotes` and `citationFields`.
- **`citationFields: true`** writes citations as Word `CITATION` fields in citation content controls and bibliographies as a `BIBLIOGRAPHY` field, with the sources in Word's source list (`customXml`). The rendered text stays as each field's result.
- **DOCX import** reads footnotes and endnotes back as footnote nodes by default (`notes: "list"` keeps the old list after a rule). `Footnotes` also parses `ol[data-type="footnotes"]`.
- **Markdown import** reads Pandoc citations (`[@key]`, `[@key, p. 12]`, `[see @a; @b]`, `[-@key]`, narrative `@key`) of known sources back into citations, in the editor's Markdown parser and in `markdownToTipTapHtml` (`citationSources`, `onCitations`). Unknown keys stay as text and are reported (`editor.storage.citation.markdownImport`). New `findPandocCitations`, `findDocumentPandocCitations`, `applyPandocCitations`, the `convertPandocCitations` command and the `convert_pandoc_citations` agent tool.
- **UI**: `CitationSourcesPanel` (list, add, edit, import and remove sources; switch the style) and `CitationPicker` (search, locator, prefix, suffix, leave out the author, preview, insert) in React and Svelte, with `useCitationSources` / `createCitationSources` over the core `createCitationSourcesStore` and form helpers. The `citation` slash item passes `suppressAuthor`.
