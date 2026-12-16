# [core/image-editor] `set_active_layer` Refused `filter-mask` Although the Skill Listed It

- **Issue / Symptom**: The image editor skill said `set_active_layer` takes `target: "filter-mask"`, but the tool's schema only allowed `pixels` and `mask`, so the call failed validation. The smart object panel's Paint button had no agent path.
- **Root Cause**: The controller's `setActiveLayer` learned the `filter-mask` target with smart objects; the tool's `enum` was not widened with it. `tests/agent-skills.test.ts` checks tool names, not argument values, so the skill and the schema drifted apart unnoticed.
- **Solution / Workaround**: The enum now has `filter-mask`, and the tool refuses it with a reason when the layer is not a smart object or has no smart filter mask (the controller alone falls back to `pixels` silently). When a controller method gains a value, widen the tool's `enum` and add a `ToolRegistry.callTool` test for it in the same change.
