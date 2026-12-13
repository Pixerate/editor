---
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Paint canvases can leave out chosen agents' cursors: `hiddenPresenceActors` on `<PaintCanvas>` and `<PaintEditor>` (React, Svelte) and `PaintCanvasView(hiddenPresenceActors:)` / `PaintPresenceOverlay(hidden:)` (Swift). A host that draws its own figure for an agent at its `PaintPresence` position uses it so the agent isn't shown twice; the agent's strokes still play live.
