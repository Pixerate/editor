# [core/brushes] The Stored-Brush Schema Is Too Strict for Patches

- **Issue / Symptom**: `update_brush { id, tip: { size: 20 } }` was refused with "Missing required property shape".
- **Root Cause**: `BRUSH_JSON_SCHEMA` requires `tip.shape`, which is right for a stored brush. The tools reused its facet schemas, and the registry validates arguments against the input schema before the handler runs.
- **Solution / Workaround**: `brushes/tools.ts` uses a copy of the facet schemas with `tip.required` removed. A patch keeps the brush's shape, and a new brush without one gets a round tip (reported in `problems`). Keep the stored-brush schema strict; relax only the tool inputs that merge.
