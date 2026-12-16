# [core/style] Merging a Variant Over Its Base Lost the Base's Sources for Sibling Fields

- **Issue / Symptom**: With `night` extending `paper`, a field `night` did not set (`palette.ground`) reported its source as the variant's layer instead of `<layer> (from paper)`, whenever `night` set a sibling in the same object (`palette.sky`).
- **Root Cause**: The merge cleared the recorded origin of every path under a key before merging into it. That is right when a value replaces an object, but an object merging into an object must keep the origins of the fields it does not touch.
- **Solution / Workaround**: Clear origins below a key only when a leaf value replaces it; when an object replaces a leaf, clear only that leaf's origin. `tests/style-extends-versions.test.ts` checks the sources of untouched siblings.
