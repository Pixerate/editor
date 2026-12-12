---
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
---

Text drawn in the primary color (links, active toolbar buttons, formula hints, layer badges) now also carries `text-primary-text`. Hosts can define an optional `primary-text` theme color, such as a darker shade that passes WCAG AA, to recolor that text without changing `primary` fills. Hosts without it are unchanged.
