# [core/typography] `document.fonts.check()` Says Yes for Fonts That Are Not Installed

- **Issue / Symptom**: A system font provider that answered `hasFont` with `document.fonts.check('16px "Some Font"')` reported every family as available, including made-up names.
- **Root Cause**: `FontFaceSet.check()` answers whether loading the matching faces *in the set* would be needed. When no `@font-face` in the set matches the family, nothing needs loading, so it returns `true`. It says nothing about installed system fonts.
- **Solution / Workaround**: `createSystemFontProvider` never uses `check()`. It answers from the metadata catalog (what is commonly installed), or from `queryLocalFonts()` when the host opts in (it prompts for permission, so it is only called when passed in). Web fonts report their own load state through `createWebFontProvider(...).loaded()`. Always ship a family inside a `resolveFontFallback` stack.
