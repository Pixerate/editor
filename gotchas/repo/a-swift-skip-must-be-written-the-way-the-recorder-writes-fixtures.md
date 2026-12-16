# [conformance] A Swift `skip` Must Be Written the Way the Recorder Writes Fixtures
- **Issue / Symptom**: Hand-editing a fixture to add `"skip": { "swift": … }` can make `node scripts/record-conformance.mjs --check` report the file out of date.
- **Root Cause**: The recorder rewrites each scenario as `JSON.stringify({ ...scenario, steps }, null, 2) + "\n"`, keeping the scenario's own key order. Any other spacing or key order differs from what it writes.
- **Solution / Workaround**: Add skips with a script that parses the file, inserts `skip` (the vector fixtures put it after `setup`, before `steps`) and writes `JSON.stringify(value, null, 2) + "\n"`. The reason names what is missing and the issue, e.g. `"Symbols and instances are not ported yet (#624)."`.
