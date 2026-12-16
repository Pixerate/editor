# [svelte/runes] Destructuring ProseMirror `$from` / `$to` in `.svelte.ts` Files Fails Compilation
- **Issue / Symptom**: Writing `const { $from, from, to } = selection;` inside a `.svelte.ts` rune module fails with `CompileError: The $ prefix is reserved, and cannot be used for variables and imports`.
- **Root Cause**: The Svelte 5 compiler reserves all local identifier names prefixed with `$` inside `.svelte` and `.svelte.ts` files for runes and store auto-subscriptions.
- **Solution / Workaround**: Rename `$`-prefixed ProseMirror properties when destructuring in `.svelte.ts` files (e.g. `const { $from: resolvedFrom, from, to } = selection;`) or access them as property lookups (`selection.$from`).
