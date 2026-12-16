# [core/tests] Failing `toEqual` on Large Typed Arrays Hangs Vitest

- **Issue / Symptom**: A deliberately broken compositor made an equivalence test run for minutes instead of failing.
- **Root Cause**: When `expect(a).toEqual(b)` fails on arrays of hundreds of thousands of elements, Vitest builds a full diff of them, which is very slow.
- **Solution / Workaround**: Compare large pixel buffers with a loop that throws at the first differing byte (`expectSameBytes` in `tests/image-layers-equivalence.test.ts`). Keep `toEqual` for small buffers.
