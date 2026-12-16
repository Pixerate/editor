# [core/tools] `run_command` Plays on the Surface Named by the Command, Not the Provider

- **Issue / Symptom**: `commands__run_command { id: 'canvas.alignMiddle' }` ran instantly even though the canvas surface was attached.
- **Root Cause**: The command tools belong to the `commands` provider, which has no surface. Playback looks a surface up by the plan's `surface`, then the provider's `playbackSurface`, id and namespace.
- **Solution / Workaround**: The command tool's plan names the surface from the command: `CommandSpec.playbackSurface`, else its `scope`, else the id's prefix (`canvas.` → `canvas`). Attach the surface under that name (the canvas demo attaches `canvas`, which is also the canvas tool provider's id), or set `playbackSurface` on the command.
