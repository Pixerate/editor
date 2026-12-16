# [Core/Import] Imported HTML loses `id` attributes: carry ids in `data-*`

- **Issue / Symptom**: DOCX captions imported with `id="cap-…"` came out with new random ids, so the cross-references imported next to them pointed at nothing.
- **Root Cause**: The importers' HTML sanitiser strips `id` (it can clash with the host page's ids) but keeps `data-*` attributes.
- **Solution / Workaround**: Emit `data-id` (and other identifying attributes as `data-*`) from importers, and have the node's `parseHTML` read `id` or, failing that, `data-id`.
