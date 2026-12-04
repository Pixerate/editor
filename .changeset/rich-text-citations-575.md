---
"@pixerate/editor": minor
---

Rich text: citations and a bibliography (`createRichTextPreset({ citations: true })`). Sources are CSL-JSON items kept on the document; citations and the self-updating bibliography render in APA 7, MLA 9, Chicago author-date, Chicago notes (citations become footnotes) or IEEE, and switching style is one undo step. Sources import from CSL-JSON, BibTeX and RIS; Markdown writes Pandoc `[@key]` citations; DOCX export writes the rendered text. Agent tools: `list_sources`, `add_source`, `update_source`, `remove_source`, `import_sources`, `list_citations`, `insert_citation`, `set_citation_style`, `insert_bibliography`. Footnote text now includes citations and other inline atoms.
