# [core/brushes] Tip Grain Hardness and Flip Only Apply to Image Sources and Stamps

- **Issue / Symptom**: Lowering hardness on an editor-stamp or sticker tip changes nothing, while an image-source tip fades towards its edges.
- **Root Cause**: Stamp tips never read hardness; applying it to every stamp would change the pixels of strokes already recorded with stamp brushes, so replays would no longer match.
- **Solution / Workaround**: `stampSampler(ref, art, hardness)` softens only `source:` refs. `dynamics.flip` mirrors any dab, but only stamps and image tips look different mirrored.
