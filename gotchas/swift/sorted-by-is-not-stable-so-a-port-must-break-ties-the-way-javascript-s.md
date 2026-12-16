# [swift] `sorted(by:)` Is Not Stable, So a Port Must Break Ties the Way JavaScript's Sort Keeps Them

- **Issue / Symptom**: A Swift port of a placement or ordering routine can give a different result from the TypeScript core when two items compare equal (two labels with the same number of clear spots, two points with the same x), and the conformance vectors then differ in a way that looks random.
- **Root Cause**: `Array.prototype.sort` is stable (equal items keep their input order); Swift's `sorted(by:)` makes no such promise.
- **Solution / Workaround**: Give every Swift comparator an explicit last tie-break on the input index (`a < b` for indices, or `offset` from `enumerated()`), as `placeLabels` and `labelHull` in `PixerateRaster/LabelPlacement.swift` do, or use an existing helper such as the vector module's `jsSorted`. Do the same in the TypeScript when the order matters to a contract, so both read alike.
