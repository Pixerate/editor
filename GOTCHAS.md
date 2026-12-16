# Known Gotchas, Pitfalls & Solutions

Known issues, framework quirks, edge cases and pitfalls across the `@pixerate/editor` packages, with their solutions and workarounds, live in [`gotchas/`](./gotchas/): **one file per gotcha**, in a folder for the module it's about.

| Folder | What's in it |
| --- | --- |
| `paint/` | Paint editor, brushes, wet media, surfaces, raster (TypeScript and Swift) |
| `vector/` | Vector editor |
| `image/` | Image editor and selection |
| `video/`, `animation/` | Video and animation editors |
| `canvas/`, `spreadsheet/`, `chart/`, `diagram/`, `color/` | Those editors and modules |
| `text/` | Rich text, track changes, grammar, Markdown, typography |
| `agent/` | Agent tools, skills, generation |
| `files/` | Saving, loading, import, export, history |
| `bindings/` | React and Svelte bindings |
| `swift/` | The Swift port in general, when no module above fits |
| `core/` | The core package in general, when no module above fits |
| `repo/` | Monorepo, builds, tests, CI, releases, the demo |

A gotcha that spans modules goes in the one it bites first; its title's `[scope]` tag still names every package it's about.

All contributors and AI assistants should check them before starting work and add one whenever they discover a new issue or solution. A reference elsewhere to "GOTCHAS.md" and an entry's title means the file in `gotchas/` with that title.

## Finding one

Search the folder rather than reading it all:

```bash
grep -ril "wet paint" gotchas/                  # files that mention a term
grep -rh "^# " gotchas/paint | grep -i swift    # titles in a module
```

## Adding one

Add a new file, `gotchas/<module>/<short-slug-of-the-title>.md`. Don't add entries to this file: when every pull request inserted its entry at the top of one shared list, they all conflicted with each other, and each conflict cost another full CI run.

```markdown
# [Scope/Area] Brief description of the issue

- **Issue / Symptom**: What goes wrong or behaves unexpectedly.
- **Root Cause**: Why it happens (e.g. ProseMirror transaction lifecycle, Svelte reactivity timing, Tailwind reset conflicts, bundling issues).
- **Solution / Workaround**: How to resolve it or avoid it.
```

To change or retire a gotcha, edit or delete its file.
