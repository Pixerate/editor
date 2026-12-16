# [swift] `swift test --skip-build` Replays the Fixtures of the Last Build
- **Issue / Symptom**: After editing a recorded scenario (`packages/conformance/domains/*/fixtures`), `swift test --skip-build` still passed against the old expectations; a deliberately broken expectation was not caught.
- **Root Cause**: `PixerateContracts` ships the conformance package as SwiftPM resources, which are copied into the test bundle when it is built. `--skip-build` reuses the copies from the last build.
- **Solution / Workaround**: Run `swift build --build-tests` (with the same flags as `swift test`) after re-recording or adding a scenario, then `swift test --skip-build`. To check that a comparison really bites, break an expectation, rebuild, run, and restore the file.
