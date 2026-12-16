# [swift] Paint Coverage Maps Store `Float32` but the Maths Goes On in Doubles
- **Issue / Symptom**: Dry strokes in Swift were one level off in a few pixels where dabs overlapped, though each dab matched on its own.
- **Root Cause**: The TS stroke coverage is a `Float32Array`. `cov[i] = next` rounds what is stored, but the same statement then uses the unrounded `next` (a double) to weight the colour. Storing `Float(next)` and reading it back for the weight loses that bit.
- **Solution / Workaround**: Store `Float(...)` exactly where the TS writes to a `Float32Array`, and keep using the local `Double` wherever the TS keeps using the JS number. `CoverageMap.accumulate` in `PixeratePaint/Paint/Brush.swift` follows this pattern.
