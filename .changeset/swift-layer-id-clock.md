---
'@pixerate/swift': patch
---

Fix new layers taking the id of a layer already in a painting reopened after a restart. Swift numbered layer ids from 1 at every launch, so hiding, editing or selecting one of the two acted on both. Ids now include the clock, as they do in the TypeScript core.
