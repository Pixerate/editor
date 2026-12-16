# [core] The Entry-Isolation Test Reads `-import"` in a String as an Import

- **Issue / Symptom**: `tests/entry-isolation.test.ts` reported a third-party package named `, artwork, shots, …` for `/animation-editor` after a default scene name `'flair-import'` was added.
- **Root Cause**: The test scans the built files with a regex for `import … "x"`. Its lookbehind does not exclude `-`, so `"flair-import"` followed by a quote matches as an import of whatever text runs to the next quote.
- **Solution / Workaround**: Don't end string literals in shipped code with `-import` or `-export` (`'from-flair'` is used instead). If such a name is needed, tighten the test's lookbehind to exclude `-`.
