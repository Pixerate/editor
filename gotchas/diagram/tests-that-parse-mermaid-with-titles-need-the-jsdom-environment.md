# [core/diagram] Tests That Parse Mermaid With Titles Need the jsdom Environment

- **Issue / Symptom**: Ported Ursula tests failed with `TypeError: DOMPurify.sanitize is not a function` inside Mermaid's `setDiagramTitle` (pie, quadrant, C4, gitGraph…), while flowchart tests passed.
- **Root Cause**: Mermaid sanitises titles and labels with DOMPurify, which needs a `window`. Ursula ran every test under jsdom from its vitest config; core's config uses the Node environment, and flowchart parsing happens to skip the sanitiser.
- **Solution / Workaround**: Start any test that calls Mermaid (`expectValidMermaid`, `mermaidDb`, `mermaidSummary`) with `// @vitest-environment jsdom`.
