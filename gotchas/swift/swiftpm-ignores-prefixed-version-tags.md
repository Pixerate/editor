# [swift] SwiftPM Ignores Prefixed Version Tags
- **Issue / Symptom**: A tag like `swift-v0.1.0` (or changesets' `@pixerate/swift@0.1.0`) cannot be used with `.package(url:from:)`; SwiftPM finds no versions.
- **Root Cause**: SwiftPM only reads tags of the form `1.2.3` or `v1.2.3` as versions and ignores every other prefix. Pixerate/schemas#70 hit the same thing.
- **Solution / Workaround**: The release workflow tags the release commit `v<version>` when `@pixerate/swift` changes ("Tag the Swift package"). Changesets tags npm packages as `@pixerate/<name>@<version>`, so plain `v…` tags only ever mean the Swift package. Never add `swift-v…` tags.
