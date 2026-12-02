---
"@pixerate/editor": patch
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
---

Keep trailing punctuation attached to inline variables and instructions on line wrap by rendering them with `inline` (`box-decoration-clone` and `whitespace-nowrap` on plain variables) instead of `inline-flex`.
