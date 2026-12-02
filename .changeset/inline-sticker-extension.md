---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Add `InlineSticker` atomic inline TipTap node extension (`@pixerate/editor` / `@pixerate/editor/extensions`) with `:shortcode:` text serialization, `insertInlineSticker` command, optional `resolveShortcode` input/paste rules, and framework node-view mounts (`createReactInlineStickerNodeView` in `@pixerate/editor-react` and `createSvelteInlineStickerNodeView` in `@pixerate/editor-svelte`). Agents get `list_inline_stickers`, `insert_inline_sticker` and `remove_inline_sticker` from `createRichTextToolProvider` when the editor has the node, and `createRichTextPreset({ inlineStickers })` installs it. `getInlineStickerNodes` reports the editor's configured `size` for stickers without their own.
