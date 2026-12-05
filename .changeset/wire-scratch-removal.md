---
'@pixerate/editor': minor
'@pixerate/editor-react': minor
'@pixerate/editor-svelte': minor
---

Image editor: procedural wire and scratch removal (#651). `removeWireOrScratch` (and the pure `removeWireOrScratchPixels`) rebuilds a corridor along a polyline from perpendicular samples on both sides, keeping gradients (`cross-fade`) or the edge the line runs along (`edge-blend`), and puts back the surrounding grain above a threshold. Deterministic, selection-limited, one undo step. New `remove_wire_or_scratch` agent tool returning the layer, the changed bounds and the number of changed pixels, and a Wire / Scratch tool in the Retouch group of the React and Svelte editors (click or drag the path, then Apply or Enter; width, sample distance, blend and grain in `<BrushOptionsBar>`).
