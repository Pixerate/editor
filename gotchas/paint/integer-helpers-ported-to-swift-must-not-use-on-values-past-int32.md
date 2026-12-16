# [core/paint] Integer Helpers Ported to Swift Must Not Use `>>` on Values Past Int32
- **Issue / Symptom**: Biopaint seeded a straight stroke segment longer than ~181 px as a single spore station in TypeScript, while Swift laid many stations along it, so tips, pixels and recorded documents diverged.
- **Root Cause**: `isqrt` halved with `>> 1`. JavaScript shifts truncate to int32, and segment lengths are squared in 1/256 px fixed point (`(182 * 256)²` > 2³¹), so the result went negative. Swift's `>>` works on 64-bit `Int` and stayed right.
- **Solution / Workaround**: Use `Math.floor(x / 2)` (exact up to 2⁵³) in TS integer code whose operands can pass 2³¹, and keep `>>` / `|0` / `Math.imul` only where int32 wrapping is the intended, ported behaviour. Test the helper with values past 2³¹.
