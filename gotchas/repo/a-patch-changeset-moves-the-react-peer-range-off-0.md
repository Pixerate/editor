# [monorepo] A Patch Changeset Moves the React Peer Range Off `.0`

- **Issue / Symptom**: The Release run failed after merging a patch changeset: `expected '>=0.46.1 <1.0.0-0' to match /^>=0\.\d+\.0.*<1/` in `packages/react/tests/react.test.ts`. PR CI passed because it runs the tests before `changeset version`.
- **Root Cause**: `updateInternalDependencies: "patch"` makes `changeset version` raise the react package's `@pixerate/editor` peer range to the new core version, which ends in `.1` after a patch release. The test assumed it always ends in `.0`.
- **Solution / Workaround**: The test accepts any `>=0.x.y <1` range. To catch this class of failure before merging, run `pnpm version-packages && pnpm test`, then discard the version changes.
