# [core/chart] Property Tests: Series Names Can Be the Text "NaN"

- **Issue / Symptom**: Adding new random steps to `chart-property.test.ts` made a seed fail with `NaN` in the SVG, although every mark was finite.
- **Root Cause**: The extra steps shifted the random sequence; a paste then named a series `NaN` (junk cell text), which the SVG legend and `<desc>` write verbatim. The test searched the whole SVG for `NaN|Infinity`.
- **Solution / Workaround**: Check geometry attributes only (`x=`, `y=`, `d=`, `cx=`, `width=`, …). When adding steps to the property test, expect other seeds to explore new paths and read the failure before assuming the new feature is at fault.
