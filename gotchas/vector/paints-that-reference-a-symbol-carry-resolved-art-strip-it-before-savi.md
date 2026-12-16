# [Core/Vector] Paints that reference a symbol carry resolved `art`: strip it before saving

- **Issue / Symptom**: A pattern fill drew nothing after an edit to its symbol, or saved documents grew with a copy of the motif on every patterned path.
- **Root Cause**: Like `instance.art`, a pattern paint's `art` is filled in from its symbol by `resolveVectorSymbols` so renderers need no symbol lookup. Paints live on paths (and in fill and stroke stacks), not on instances, so code that only walked instances neither refreshed nor stripped them.
- **Solution / Workaround**: Walk every paint slot with `mapVectorPathPaints` (fill, stroke and each layer) when resolving or stripping symbol art, and keep `stripVectorPatternArt` in `stripVectorSymbolArt`. Tests should compare `c.toJSON()`, which must hold no `art` on a pattern.
