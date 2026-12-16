# [core/diagram] `pie` Is No Longer a Text-Only Example

- **Issue / Symptom**: Tests and examples that used `pie` to show "this family is kept as text" (validation refusals, `render_diagram` refusals, `<MermaidThumbnail fallback>`) started failing once the statement adapters were ported.
- **Root Cause**: Pie, mindmap, quadrant, C4, architecture, sequence, gitGraph, Gantt, timeline, journey, XY and radar are now `editable` and drawn as scenes.
- **Solution / Workaround**: Use `sankey-beta` (or block, packet, kanban, treemap) as the render-only example.
