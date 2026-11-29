---
"@pixerate/editor": minor
---

Agents can now use footnotes, bookmarks, cross-references and tables of contents (#565). `createRichTextToolProvider` adds `list_footnotes`, `insert_footnote`, `update_footnote`, `remove_footnote`, `list_bookmarks`, `add_bookmark`, `remove_bookmark`, `list_cross_reference_targets`, `insert_cross_reference`, `list_tables_of_contents`, `insert_table_of_contents` and `update_table_of_contents` for each extension the editor has. The list tools stay on a read-only document, and each write is one undo step that leaves the person's selection where it was. With presence typing on, `replace_text` now shows its checking sweep over what it found before it replaces it, and searches again if the text changed meanwhile (#895). The `pixerate-rich-text` and `pixerate-rich-text-report` skills cover the new tools.
