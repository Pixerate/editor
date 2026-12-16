# [swift] A Path Dependency's Package Identity Is Its Directory Name
- **Issue / Symptom**: `.product(name: "PixeratePaintUI", package: "editor")` in `apps/swift-demo` fails to resolve in a git worktree or in a checkout whose directory has another name.
- **Root Cause**: SwiftPM names a local package after the last component of its path, not after the `name:` in its manifest.
- **Solution / Workaround**: The demo declares `.package(name: "Pixerate", path: "../..")` and refers to `package: "Pixerate"`, which resolves whatever the checkout directory is called.
