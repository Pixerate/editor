---
'@pixerate/editor-svelte': patch
'@pixerate/editor-react': patch
---

Use semantic Tailwind design tokens (`foreground`, `muted`, `input`, `primary`, `destructive`) in `StickerLibraryPicker`, `StickerInsertPanel` and the paint editor's sticker picker, so sticker panels follow the host theme. Selected chips now use the theme's `primary` colour instead of indigo, and the tint checkbox uses `accent-primary`.

`PaintEditor`'s root now carries the `dark` class. Its own chrome is always dark slate, so for apps whose theme switches on `.dark` (as shadcn's does) this makes token-styled panels inside it, and any content you render inside it, use the dark tokens and `dark:` variants. Themes that don't key on `.dark` are unaffected.
