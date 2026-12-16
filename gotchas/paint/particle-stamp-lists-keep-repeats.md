# [core/brushes] Particle Stamp Lists Keep Repeats

- **Issue / Symptom**: `uniqueItems` on `tip.stamps` rejected the `bokeh-dots` and `twinkle-sparks` presets.
- **Root Cause**: For particle marks, repeated stamps weight the order (`['dot', 'dot', 'ring']` is two dots per ring). Only sticker (`objects`) marks count each stamp once, and `normalizeStickerSettings` dedupes those itself.
- **Solution / Workaround**: The schema allows repeats in `tip.stamps`. Don't dedupe stamp lists in shared code.
