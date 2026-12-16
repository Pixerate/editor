# [core/import] PDF Running-Header Detection Normalises Digits, So Synthetic Fixtures Must Vary Words

- **Issue / Symptom**: A three-page test fixture lost its first body line on every page as a "running header".
- **Root Cause**: Edge rows are compared with digits replaced by `#` so `Page 3 of 9` matches `Page 4 of 9`; generated prose like `p1w0 p1w1 …` / `p2w0 p2w1 …` then normalises to the same text on every page.
- **Solution / Workaround**: Build multi-page fixtures from different words per page (not just different numbers). Real body text practically never repeats at the same page edge across half the pages. Separately, use loop-based `minOf` / `maxOf` instead of `Math.min(...values)` on per-page arrays: spreading tens of thousands of fragments overflows the call stack.
