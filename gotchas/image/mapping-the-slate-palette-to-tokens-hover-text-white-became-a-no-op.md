# [react|svelte/image-editor] Mapping the Slate Palette to Tokens: `hover:text-white` Became a No-Op

- **Issue / Symptom**: After moving the image panels from slate / indigo classes to shadcn tokens, small buttons showed no hover state at all.
- **Root Cause**: The old buttons were `text-slate-300 hover:text-white`; both map to `text-foreground`, so the hover changed nothing. Light themes also lose contrast tricks that relied on a dark background (white text on `bg-slate-800`).
- **Solution / Workaround**: Hover states use a background (`hover:bg-muted`, or `hover:bg-accent hover:text-accent-foreground` on `bg-muted` buttons), and filled controls pair `bg-primary` with `text-primary-foreground`. Use the constants in `image-editor/styles.ts` rather than writing new combinations. `tests/image-editor-tokens.test.*` fails if a slate / indigo / purple / emerald / rose class comes back in any tab.
