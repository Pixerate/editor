# [markdown-conformance] CommonMark Delimiter Rules Shift Delimiters Across Unicode Selection Markers

- **Issue / Symptom**: In markdown serialization with selection markers (e.g. `⟦`, `⟧`), `tiptap-markdown`'s `trimInline` serializer shifted delimiters across selection markers (e.g. `**⟦wor**⟧ld` instead of `⟦**wor**⟧ld`).
- **Root Cause**: `\u27e7` (`⟧`) is classified as Unicode punctuation. CommonMark's `scanDelims.can_close` returns `false` if a closing delimiter (`**`) is preceded by punctuation (`⟧`) and followed by an alphanumeric character (`l`). `tiptap-markdown` consequently treats it as non-closing and pulls delimiters before the closing bracket.
- **Solution / Workaround**: When serializing selection markers through ProseMirror / TipTap transactions, insert temporary alphanumeric tokens (`ZCONFOPENZ`, `ZCONFCLOSEZ`, `ZCONFCARETZ`) with appropriate mark sets, run the serializer, and replace the alphanumeric tokens with `⟦`, `⟧`, and `‸`.
