# [core/tools] `anyOf` / `oneOf` Errors Must Point at the Closest Branch

- **Issue / Symptom**: With composition keywords, a validator that only says "does not match any schema" leaves a model guessing. A model that retries blindly tends to swap to the other branch instead of fixing the one field it got wrong.
- **Root Cause**: Every branch fails for its own reasons, and reporting all of them buries the useful one.
- **Solution / Workaround**: `validateJsonSchema` reports one summary error plus the errors of the branch with the fewest errors (usually the one whose `const` discriminator matched). `$ref` only resolves local pointers (`#`, `#/$defs/...`) and stops after 32 hops, so recursive schemas (`items: { $ref: "#" }`) work and cycles can't hang the registry. Keywords it doesn't know are ignored, so tool authors should stick to the documented list.
