# [react|svelte/chart] Tooltip Colours Need Chained Fallbacks, Not a Fixed One

- **Issue / Symptom**: In the dark demo, the chart tooltip drew its title and values in near-black on a near-black background. The swatches and series names were visible.
- **Root Cause**: The tooltip used `var(--popover, #ffffff)` and `var(--popover-foreground, #0f172a)`. The demo defines `--popover` (dark) but not `--popover-foreground`, so the text fell back to the light-theme colour. A fixed fallback is only right when the host defines neither token.
- **Solution / Workaround**: Chain to the base tokens: `var(--popover, var(--background, #ffffff))` and `var(--popover-foreground, var(--foreground, #0f172a))`. Pair any token whose partner may be missing with a fallback through the base token of the same theme.
