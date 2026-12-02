---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Removes the deprecated `AgentPresenceLayer` (React and Svelte canvas entries) and the `AgentPresence` type (`@pixerate/editor/agent`) (#521). Nothing rendered them; draw agent cursors with `PresenceLayer` and agent playback (`createAgentPlayback` with `useCanvasPlaybackSurface` / `createCanvasPlaybackSurface`), which plays every canvas tool call.
