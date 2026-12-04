---
"@pixerate/editor": minor
---

Rich text: numbered captions for figures, tables and equations (`createRichTextPreset({ captions })`). Captions number themselves per label in document order (optionally by chapter), skip tracked deletions, and can be listed with a self-updating list of figures. Cross-references can point at captions and show "Figure 3", "3" or the caption text. DOCX export writes Word SEQ and REF fields and import reads them back. Agent tools: `list_captions`, `add_caption`, `update_caption`, `remove_caption`, `insert_list_of_captions`, and `insert_cross_reference` gains `targetType: "caption"` and `format`.
