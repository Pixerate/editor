# [swift/paint] A New Stroke Twin Goes in `buildTwins`, Not `PaintStrokeSession.init`

- **Issue / Symptom**: After the phosphor twin was added, `testPaintScenarios` crashed with signal 10 (stack overflow).
- **Root Cause**: In debug builds the frame of `PaintStrokeSession.init` grew past the conformance runner's 512 KB task stack, the same overflow as "Portal exits replay wrong".
- **Solution / Workaround**: The twin set-ups (light, fluor, thermo, chroma, phosphor, ferro) live in `@inline(never) private func buildTwins(_:)` in `Stroke.swift`, called after `apply` is set and before `buildEngine`. Put any new twin there, and have every twin helper clear the other twins (`t.phosphor = nil`, …), or a twin opens a twin of its own.
