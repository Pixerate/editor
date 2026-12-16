# [core/chart] A User Drag During an Agent Performance Ends the Agent's Undo Step

- **Issue / Symptom**: If the user drags a bar while `ChartDirector` is acting out an agent's edits, the agent's edits before and after the drag become separate undo steps.
- **Root Cause**: `ChartController` holds one gesture at a time; `beginGesture` from the user's drag ends the director's gesture.
- **Solution / Workaround**: Accepted: both sets of edits still apply and undo correctly, only the grouping differs. Hosts that need strict grouping can disable editing (`editable={false}`) while `presence` shows an active actor.
