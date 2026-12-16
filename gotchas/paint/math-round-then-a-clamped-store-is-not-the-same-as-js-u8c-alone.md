# [swift/paint] `Math.round` Then a Clamped Store Is Not the Same as `JS.u8c` Alone

- **Issue / Symptom**: Once `time-machine.json` scraped real impasto paint, the Swift document after the scraper stroke differed from TS (layer alpha and impasto height off by 1 on a few pixels), though pixels were within tolerance.
- **Root Cause**: TS wrote `u8[i] = Math.round(x)`: `Math.round` rounds .5 up, then the store is exact. Swift wrote `JS.u8c(x)`, which emulates a bare `Uint8ClampedArray` store and rounds .5 to even. They differ only on exact halves, which `a0 * 255 * keep` hits.
- **Solution / Workaround**: Port `Math.round(x)` into a clamped array as `JS.u8c(JS.round(x))`. Use `JS.u8c(x)` alone only where TS stores the unrounded value.
