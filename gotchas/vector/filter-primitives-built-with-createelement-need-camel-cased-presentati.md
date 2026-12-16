# [react/vector] Filter Primitives Built with `createElement` Need Camel-Cased Presentation Attributes

- **Issue / Symptom**: The console showed "Invalid DOM property `flood-color`. Did you mean `floodColor`?" for every drop shadow and inverted luminance mask, although they drew correctly.
- **Root Cause**: `VectorRenderFilter` primitives carry SVG attribute names (`flood-color`, `flood-opacity`) so Svelte and the SVG export can write them as they are. React maps SVG presentation attributes from camel-cased props and warns on the hyphenated spelling.
- **Solution / Workaround**: React's `VectorFilterDefs` camel-cases hyphenated keys before `createElement` (`flood-color` → `floodColor`); the core data keeps SVG names. A React test spies on `console.error` while rendering a filter. React reports each such warning once per page, so check with a fresh render, not by reloading a page whose console already showed it.
