---
"@pixerate/editor": minor
"@pixerate/editor-svelte": minor
---

Floating, dockable panels for any editor workspace. `@pixerate/editor/panel-layout` is a headless layout store (`createPanelLayout`). With it, several panels can be open at once and the person can:

- float them, snap them to edges, insets and each other, and glue them together;
- group them as tabs;
- fold them to their title bar, or tuck them to an edge as a handle.

The host decides which panels exist (`setAvailable`), and the arrangement is kept through a storage adapter. It also has the spring, momentum and rubber-band maths a renderer needs (`springStep`, `springEasing`, `PANEL_MOTION`, `projectRelease`, `rubberband`). `@pixerate/editor-svelte/panel-layout` adds `PanelWorkspace` and `FloatingPanel`. Their interruptible spring motion respects reduced motion, and they cover keyboard moves and tablists.
