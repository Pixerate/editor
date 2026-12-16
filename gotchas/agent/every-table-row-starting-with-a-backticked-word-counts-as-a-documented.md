# [core/skills] Every Table Row Starting With a Backticked Word Counts as a Documented Tool

- **Issue / Symptom**: A reference skill's explanatory tables (a facet table whose first cells were `` `kind` ``, `` `tip` ``…) made `agent-skills.test.ts` report them as stale tools.
- **Root Cause**: The test reads every table row whose first cell is a backticked name (`^| \`name\` |`) as a documented tool, whatever table it is in.
- **Solution / Workaround**: Only tool and command tables start their rows with a backticked name. Start other tables' first cells with plain words ("Kind", "Canvas (`canvas`)").
