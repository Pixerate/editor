# [core|react|svelte] Inline variable and instruction spans with `inline-flex` orphan trailing commas on line wrap

- **Issue / Symptom**: When a prompt containing `{variable},` or `__instruction__,` wraps at the end of a line, the trailing comma (or `.`, `;`, `:`, `)`) breaks onto the start of the next line by itself instead of wrapping together with the variable or instruction chip.
- **Root Cause**: `display: inline-flex` creates an atomic inline-level box; per CSS Text Level 3 §5.1, browsers treat an atomic inline box as a soft wrap opportunity boundary even immediately before non-breaking punctuation like `,`.
- **Solution / Workaround**: Use `display: inline` with `box-decoration-clone` (plus `whitespace-nowrap` on plain variables without defaults or descriptions) instead of `inline-flex` on `GradientText` decorations and `TemplateRenderer` spans so standard Unicode line-breaking keeps trailing punctuation attached to the token.
