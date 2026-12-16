# [core/color] Accessible Colour Suggestions Must Be Judged After Rounding to Hex

- **Issue / Symptom**: `check_color_contrast` (and the new typography check) sometimes suggested a foreground that failed AA when checked again, e.g. 4.48:1 for a 4.5:1 target.
- **Root Cause**: The OKLCH lightness search tested the unrounded candidate, which just passed, then returned `formatHex(candidate)`. Rounding each channel to 8 bits moves luminance enough (about 0.02 in ratio near mid-greys) to drop it below the threshold.
- **Solution / Workaround**: `suggestAccessibleForeground` (`color/suggest.ts`, shared by the colour and typography tools) parses each candidate back from its hex string before measuring it, so the returned colour is the one that was checked.
