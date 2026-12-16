# [core/tokens] Alias Cycles Must Be Checked Across Every Mode, and W3C Names Cannot Be Both Token and Group

- **Issue / Symptom**: `a → b` in Light and `b → a` in Dark looked acyclic per mode, but resolving `a` with a context of another collection (or after the default mode moved) looped; exporting `color` and `color/bg` produced invalid DTCG JSON (a token with children).
- **Root Cause**: Aliases are resolved with the target's own collection mode, so a chain can switch modes part-way; DTCG distinguishes tokens (`$value`) from groups, and names map onto paths.
- **Solution / Workaround**: `checkTokenAlias` searches alias edges of all modes (refusing any cycle), `resolveToken` still guards with a visited set and reports `cycle`. Variable names refuse `.`, `{`, `}` and a leading `$` per group, and a name that is a prefix group of another (`color` vs `color/bg`) is refused with `name-conflict`.
