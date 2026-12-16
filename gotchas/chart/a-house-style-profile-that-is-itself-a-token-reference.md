# [core|swift/chart] A House-Style Profile That Is Itself a `$token` Reference

- **Issue / Symptom**: With `chart.json` set to `{ "$token": "…" }`, every `createStyleResolver` call (`check_chart_style`, `get_style`) used to fail with `Cannot destructure property 'checks' of 'resolved' as it is undefined.` (#768).
- **Root Cause**: `resolveTokens` turns a root token reference into `undefined` (or into a scalar such as a colour), and `const { checks, ...rest } = resolved` assumed an object.
- **Solution / Workaround**: The loader checks the resolved value is a plain object first. Unresolved, the profile is left out as `chart.json is left out: profile: …`; resolved to a scalar, as `chart.json must hold a JSON object; its token reference resolves to …`. Swift's `loadChartStyleProfile` does the same (scenario `style-token-root`); its `loadFailure` throw path is gone. Root-level token errors say `profile`, not an empty path.
