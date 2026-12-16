# [swift] The Swift PSD Writer Leaves Layer Styles Out
- **Issue / Symptom**: `export_psd` in Swift writes the same bytes as the TS core for pixel layers, groups, masks, locks and the merged image, but a layer with layer styles gets no `lfx2` block and an extra warning naming it.
- **Root Cause**: Only the part of `image-editor/psd/export.ts` that paint layers need without styles was ported (`PixerateRaster/PSD.swift`); the descriptor writer, `writeLfx2` and pattern embedding were not.
- **Solution / Workaround**: The merged image still shows the styles. Port `psd/descriptor.ts` and `writeLfx2` (and `Patt` for pattern effects) when a scenario exports styled layers to PSD, and drop the warning.
