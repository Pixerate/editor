# [changesets/release] Peer Dependency Range Assertions in Package Tests

- **Issue / Symptom**: The `Release` workflow fails at the `pnpm test` step after `pnpm version-packages` (`changeset version`), with an assertion error such as `expected '>=0.30.0 <1.0.0-0' to be '>=0.29.0 <1'`.
- **Root Cause**: `@changesets/cli` automatically synchronizes and bumps `peerDependencies` across monorepo workspace packages when a core package version increments. Any unit tests asserting strict exact string equality against a static version string fail as soon as Changeset bumps the package in the release pipeline.
- **Solution / Workaround**: Test package.json `peerDependencies` using regex patterns that accommodate dynamic minor/patch version increases (e.g. `expect(pkg.peerDependencies["@pixerate/editor"]).toMatch(/^>=0\.\d+\.0.*<1/)`) while still enforcing exclusion from direct `dependencies`.
