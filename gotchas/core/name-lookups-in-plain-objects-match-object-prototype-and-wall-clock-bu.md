# [core|swift/effects] Name Lookups in Plain Objects Match `Object.prototype` (and Wall-Clock Budgets Stay Out of Tool Results)

- **Issue / Symptom**: In pixel expressions, `let toString = 1` was refused as "a built-in value", and `toString(1)` reported a nonsense argument count, while Swift accepted both. Separately, a `save_authored_effect` result with the trial render's milliseconds made the conformance recorder fail as "not deterministic".
- **Root Cause**: `name in PIXEL_BUILTINS` (and `PIXEL_FUNCTIONS[fn]`) also finds inherited keys such as `toString` and `constructor`. Timings depend on the machine.
- **Solution / Workaround**: Look names up with `Object.hasOwn` (or a `Map`) in any table that user text indexes. Keep timing-based checks (trial render, live frame budget) as pass/refuse decisions with a message, never as numbers in a recorded result. Tests reach the budget paths with a limit of 0 (`authoredEffectLimits: { trialRenderMs: 0 }`), which every render meets or exceeds.
