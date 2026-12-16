# [swift] A Paint Document Can Hold NaN in Memory; Compare It as JSON

- **Issue / Symptom**: After a culture tip with a field that is not a number loaded, Swift's save → load → save check failed (`null` came back as 0), and the recorded document compared unequal although both printed `null`.
- **Root Cause**: TS reads the field as NaN (`Math.round(undefined)`) and keeps it; `toJSON()` returns an object, so a reload in the same session sees NaN again, and only `JSON.stringify` prints it as `null`. `JSONValue.number(.nan)` is not equal to itself or to `.null`.
- **Solution / Workaround**: `CultureTip.nonFinite` keeps the NaN / ±Infinity bit patterns and `json` writes them as numbers (which print as `null`). Conformance values are compared as `JSON.parse(JSON.stringify(v))` would give them: `normalizeConformanceValue` and the round-trip host use `JSONValue.asJSON` (non-finite numbers become `null`).
