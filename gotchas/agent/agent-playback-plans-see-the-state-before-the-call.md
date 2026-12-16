# [core/tools] Agent Playback Plans See the State Before the Call

- **Issue / Symptom**: A tool's `plan` that looks up the id the call is about to create finds nothing, so the cursor goes nowhere; or the post-roll ring sits where a node used to be.
- **Root Cause**: `AgentPlayback` runs `plan(args, state)` before the handler (the call has not happened yet), and the post-roll locates result ids right after the handler returns. A host that updates React state asynchronously still has the old nodes in `getNodes()` at that moment.
- **Solution / Workaround**: Plan toward where the change will land (the canvas planner already computes a new node's position; `planCanvasToolPlayback` uses it) and leave created ids to the post-roll, which reads them from the result. Give the surface's `getNodes` a live copy that `applySteps` updates synchronously (the demo's `live` ref in `CanvasTab.tsx`), not React state that renders later.
