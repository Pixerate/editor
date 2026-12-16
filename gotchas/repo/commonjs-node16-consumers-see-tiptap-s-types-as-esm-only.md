# [monorepo/types] CommonJS `node16` Consumers See TipTap's Types as ESM-Only

- **Issue / Symptom**: Type-checking our `.d.cts` files with `skipLibCheck: false` under `module: node16` reports TS1479, TS1541 and TS1542 on every import of `@tiptap/*` and `tiptap-markdown` (135 in all).
- **Root Cause**: Those packages are `"type": "module"` and give one `.d.ts` for both `import` and `require`, so TypeScript treats their types as ESM-only. A consumer that imports TipTap directly from CommonJS gets the same errors.
- **Solution / Workaround**: Nothing to fix on our side: their types still resolve (not `any`), and `skipLibCheck` hides the errors. `scripts/check-packages.mjs` tolerates exactly these codes, only in our declaration files and only for third-party specifiers, so a broken import of our own still fails it.
