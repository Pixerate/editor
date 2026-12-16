# [core/skills] A Workflow Eval That Accepts Only Its Own Solution

- **Area**: `skills/*/evals/*.json`
- **Symptom**: An agent that followed the workflow skill still failed the eval. In `neutralise-cast` Pixie fixed white balance with the base sliders, which the skill allows; in `grounding-shadow` she cut the product out with `separate_subject` (a masked layer).
- **Root Cause**: The checks were written from the eval's own `solution`: "an adjustment layer exists", "a pixel layer has the product's bounds", and a card brightness only that solution's levels produced.
- **Solution**: Write each check from the skill's quality bar and the user's words, and accept every route the skill offers (`$in` for alternatives, `$expr` across layers). `agent-skill-evals-alternatives.test.ts` proves the other routes pass; add a case when an eval's check names one specific way.
