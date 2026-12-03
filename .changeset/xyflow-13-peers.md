---
"@pixerate/editor-react": patch
"@pixerate/editor-svelte": patch
---

Accept React Flow 13 (`@xyflow/react` `^12.0.0 || ^13.0.0`) and Svelte Flow 2 (`@xyflow/svelte` `^1.6.0 || ^2.0.0`) as optional peers. With React Flow 13, `onNodesChange` receives a `NodeChangeset`: pass `changeset.toArray()` to `snapPositionChanges`, `snapResizeChanges` and `noteChanges`, and apply the result with `new NodeChangeset(changes).applyTo(nodes)`.
