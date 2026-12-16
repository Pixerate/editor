# [core/chart] Atomic `run_commands` Only Covers Edits in the Registry's History

- **Issue / Symptom**: `run_commands { atomic: true }` left chart edits applied after a later step failed.
- **Root Cause**: The batch is a `history.batch` on the `CommandRegistry`'s own `history`. A `ChartController` created without `history` records into its own `HistoryManager`, which the batch never sees.
- **Solution / Workaround**: Share one `HistoryManager` between the registry (`new CommandRegistry({ history })`) and the controllers (`new ChartController({ history })`). Without a registry history, atomic batches are refused with a sentence.
