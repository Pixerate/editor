# [swift] A `nil` in a Ternary Becomes `JSONValue.null`

- **Issue / Symptom**: After a source edit dropped an authored effect's paint hint, the exported Swift document had `"paint": null`, and reopening it was refused (`/paint: must be an object`); TS left the field out.
- **Root Cause**: `JSONValue` conforms to `ExpressibleByNilLiteral`. In `cond ? value : nil` (or a `flatMap` closure returning it) where `value` is a `JSONValue`, the `nil` is typed as `JSONValue.null`, so the result is `.some(.null)`, not `Optional.none`. Assigning that to a `JSONObject` key writes `null` instead of removing the key.
- **Solution / Workaround**: Give the variable an explicit `JSONValue?` type and clear it with `Optional<JSONValue>.none` (as the codebase does elsewhere), or use `if let` instead of a ternary. Treat any `nil` next to a `JSONValue` as suspect.
