# [demo] Editing a Skill File Mid-Run Replaces the Demo's Tool Registry

- **Issue / Symptom**: A scripted agent run failed with `Unknown tool "image__render_preview"` halfway through, after a `SKILL.md` was edited.
- **Root Cause**: `apps/demo/src/agentTools.ts` imports the skills with `import.meta.glob`, so Vite's hot reload re-evaluates that module and creates a new, empty `demoToolRegistry` while the old editors are still registered with the old one.
- **Solution / Workaround**: Reload the page after editing skills before playing demo scripts, or run demo sweeps only after the edits.
