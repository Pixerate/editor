# [tests] Writing Tests That Pass on CI: Fix the Cost, Not the Timeout

- **Issue / Symptom**: PRs failed at random with "Test timed out in 5000ms" (the brush panel tests in React and Svelte in #268, #270, #282 and #283; wet-media, image-layer and raster-effect tests before them), and passed on a re-run. Each PR raised one test's timeout, and the next slow test failed the next PR. The Release workflow re-runs the suite, so one flake can stop a publish.
- **Root Cause**: GitHub's ubuntu-latest runners are ~3× slower than a laptop and run 3 test files at once, so a test that takes 1.5–2 s locally takes 5 s there on a bad run. The usual costs:
  - Rendering every item of a library on mount: `BrushPanel` paints a thumbnail stroke for each of ~55 brushes on every render, and saving a brush renders them all again. Any test rendering `BrushPanel` or `PaintEditor` paid several seconds.
  - Two tests doing the same heavy work (both core paint tests rendered every brush thumbnail).
  - Simulations run for more steps, or over a bigger canvas, than the property needs (100 + 70 wet steps to show determinism; a 900 × 700 canvas for effect maps, whose cost follows the layer's bounds).
  - Wall-clock assertions with little headroom: an "O(log n)" check allowed 2.5× for 4× the input, where log growth is ~1.2× and noise on a loaded runner can exceed 2×.
- **Solution / Workaround**:
  - Keep every test under ~1 s locally (`npx vitest run <file> --reporter=verbose` prints times). On CI, `vitest.slow-tests.ts` adds a warning annotation and a step-summary row for each test that uses 40 % of its timeout; fix those rather than waiting for them to fail.
  - Panel tests check wiring: stub expensive rendering they don't assert on. `stubBrushThumbnails()` (`packages/react|svelte/tests/paint-thumbnails.ts`) returns blank thumbnails and lets the test check one was requested per brush; the pixels are tested once in core.
  - Shrink fixtures to the smallest that still shows the property (one tile, few steps, a canvas just over the tile edges you need), and split a test that loops over many cases with `it.each` so each case gets its own timeout.
  - Count work instead of timing it where the code exposes it: recalculation stats, `vi.spyOn` call counts (e.g. interval-tree nodes visited in `spreadsheet-recalc.test.ts`), or `arrayVisits` for private module code (see "A Growth Test Must Do the Same Work at Both Sizes"). Check such a count by breaking the code once and watching the test fail. Where only time will do, use `measureGrowth` (see "Timing Tests Flake in the Release Run Unless They Use `measureGrowth`").
  - Use fake timers (`vi.useFakeTimers()`, `vi.advanceTimersByTime`) for debounces, dwell times and animations, never real `setTimeout` waits.
  - Benchmarks go in `*.bench.test.ts` files that skip unless their environment variable is set (e.g. `WET_BENCH=1`).
  - Raise a timeout only for work that is slow by design and can't be smaller (real ffmpeg runs, growth measurements), with a comment saying why.
