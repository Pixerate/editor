# [core/image-editor/selection] Decontaminating a Layer via Copy Read Black as the Background

- **Issue / Symptom**: With output `new-layer` and Decontaminate Colors, edge pixels turned dark and bluish instead of taking the subject's colour.
- **Root Cause**: The background colour was estimated from the new layer's own pixels. Layer via Copy creates a surface that covers only the selection's bounds, so `readRegion` returned transparent black outside them, and those zeros were averaged in as the background.
- **Solution / Workaround**: `decontaminateLayer` estimates colours from the source layer, whose background is still there, and writes only RGB into the new layer, keeping the new layer's alpha. Any edge-colour estimate on a cut-out layer should read the layer it was cut from.
