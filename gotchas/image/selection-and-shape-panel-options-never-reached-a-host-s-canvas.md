# [svelte/image-editor] Selection and Shape Panel Options Never Reached a Host's Canvas

- **Area**: Svelte `LayerPanel`, `ImageEditorCanvas` (`selectionOptions`, `shapeOptions`, `typeOptions`)
- **Symptom**: In a host sidebar built from `layerPanels` + `LayerPanel` (Pixerate's Image Studio), picking Lasso in the Selection panel or Ellipse in Shape Options changed nothing on the canvas: it kept selecting with the Magic Wand and drawing rectangles.
- **Root Cause**: `LayerPanel` kept its own `$state` copies of the options. The canvas takes them as props from the host, which never saw the panel's copies.
- **Solution**: `LayerPanel` takes bindable `selectionOptions`, `shapeOptions` and `typeOptions`. A host binds the same state to the panel and the canvas. Unbound, the panel still keeps its own (the editor's own `ImageEditor` is unaffected).
