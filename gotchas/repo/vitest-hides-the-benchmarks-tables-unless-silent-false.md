# [ci] Vitest Hides the Benchmarks' Tables Unless `--silent=false`
- **Issue / Symptom**: `DEEP_BENCH=1 vitest run tests/raster-deep.bench.test.ts` passed but printed no timing table; the same happened for `WET_BENCH` and `SELECTION_BENCH`, so the scheduled benchmark job would have recorded nothing for them.
- **Root Cause**: Vitest 5 drops the console output of passing tests by default, and those benchmarks only `console.log` their results (the image-layers, spreadsheet and transform benchmarks also write `*_BENCH_OUT` files).
- **Solution / Workaround**: Run them with `vitest run --silent=false` (as `.github/workflows/scheduled-suites.yml` does, teeing the log into the step summary and artifact), or add a `*_BENCH_OUT` file to the benchmark.
