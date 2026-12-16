# [core/canvas] Variant Switches Match Layers by Name, and Text Layers Are Often Named by Their Content

- **Issue / Symptom**: Switching an instance from `State=Default` to `State=Hover` lost the text override on its label and gave the label a new id.
- **Root Cause**: Layers of two variants are different nodes, so the rebuild matches old copies to the new variant's layers by their name path (`Frame/Label`). `getLayerName` falls back to `data.label`, which for text nodes is the text itself, and that differs between variants ("Default" / "Hover").
- **Solution / Workaround**: Give layers that must match across variants (or swaps) a stable `data.name`; it wins over `data.label` for matching. Matching inside one main uses the source id first, so plain main edits never depend on names.
