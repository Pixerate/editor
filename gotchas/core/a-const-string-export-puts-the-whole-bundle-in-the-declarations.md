# [core/page-kit] A `const` String Export Puts the Whole Bundle in the Declarations

- **Issue / Symptom**: `dist/page-kit/bundle.generated.d.ts` was as large as the bundle (53 kB) and repeated it.
- **Root Cause**: `tsc` declares an unannotated `export const X = "…"` with its literal type, so the declaration carries the whole string.
- **Solution / Workaround**: `scripts/build-page-kit.mjs` writes `export const PAGE_KIT: string = …`. Annotate any large generated string constant as `string`.
