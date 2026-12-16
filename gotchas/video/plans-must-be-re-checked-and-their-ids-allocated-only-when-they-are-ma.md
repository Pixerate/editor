# [core/video-editor] Plans Must Be Re-Checked, and Their Ids Allocated Only When They Are Made

- **Issue / Symptom**: A plan proposed before other edits could apply ops to clips that had moved or gone. A refused proposal also used up the next plan id, so agents told to apply "plan1" found "plan2".
- **Root Cause**: A plan is a list of edits worked out against the project as it was. The id counter advanced before the edits were validated.
- **Solution / Workaround**: The controller remembers the project each plan was made against. `isPlanStale` compares it with the current one, and `applyPlan` re-runs the edits on the current project, refusing (with the plan kept open) when they no longer apply. Ids are reserved only after `planVideoEdits` succeeds. Plans are view state: they are not in the project or the undo history, and applying one is a single undo step labelled with its title.
