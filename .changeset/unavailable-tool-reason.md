---
"@pixerate/editor": minor
"@pixerate/swift": patch
---

A tool a provider hides for now says why when it is called (#509). `AgentToolProvider` takes an optional `unavailableTool(name)` returning the reason a tool it has is not listed (a write tool on a read-only document); calling that tool then fails with `Tool "video__add_video_clip" is not available now: The video project is read-only.` instead of "Unknown tool", still as an `unknown_tool` error. New `unavailableToolMessage`. The video editor's tool provider uses it for its write tools. The Swift `ToolRegistry` and `AgentToolProvider` match.
