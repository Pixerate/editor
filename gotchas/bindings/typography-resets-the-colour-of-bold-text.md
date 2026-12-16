# [svelte/rich-text] Typography Resets the Colour of Bold Text

- **Issue / Symptom**: Making coloured or gradient text bold in `EditableTextNodeEditor` turned it white (or the theme's bold colour). Italic, links and inline code did the same.
- **Root Cause**: The editor content uses Tailwind Typography (`prose`), which sets `color: var(--tw-prose-bold)` on `strong` (and its own colours on `a` and `code`). A colour mark renders as a span around the `strong`, so the span's colour (or a gradient's `text-transparent`) never reaches the text.
- **Solution / Workaround**: Inline marks inside `.pixerate-editor-content` use `color: inherit`. Colour marks that wrap text must not rely on the inner element keeping their colour.
