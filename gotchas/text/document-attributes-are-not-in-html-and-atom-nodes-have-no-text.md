# [Core/Rich text] Document attributes are not in HTML, and atom nodes have no text

- **Issue / Symptom**: Citation sources kept on `doc.attrs` vanished after `getHTML()` → `setContent()`, and `getFootnotes()` returned an empty `text` for a footnote holding only a citation.
- **Root Cause**: `getHTML()` serialises the document's content, never the doc node's own attributes. Separately, TipTap does not turn `renderText` into ProseMirror's `leafText`, so `node.textContent` is empty for inline atoms (citations, cross-references).
- **Solution / Workaround**: Keep a copy of document-level data on the nodes that need it (citations carry `data-sources` and `data-style`, the bibliography carries every source) and restore the doc attributes from them when such nodes are inserted (`recoverSources` in `citations.ts`). Read text with `textBetween(..., leafText)` that falls back to the atom's `runs` or `label` attribute, as `footnoteText` does.
