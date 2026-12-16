# [core/text] `r.pos += r.u16()` Reads the Old Position Before the Call Advances It

- **Issue / Symptom**: The OpenType reader drew garbage glyph outlines (points shifted and mixed on and off curve) for a valid TrueType font.
- **Root Cause**: In `x += f()` JavaScript reads `x` before calling `f`, so `r.pos += r.u16()` added the instruction length to the position from before the two-byte length was read, landing two bytes short.
- **Solution / Workaround**: Read into a local first (`const n = r.u16(); r.pos += n;`). Watch for the same pattern with any reader whose methods move a cursor.
