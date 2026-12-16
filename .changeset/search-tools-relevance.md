---
'@pixerate/editor': patch
---

Drop weak partial matches on multi-word queries in `searchTools` so `search_tools` reports no match instead of unrelated tools, and map `deconstruct` to `split` / `decompose`.
