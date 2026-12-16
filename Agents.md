# Agent & Contributor Guidelines (`Agents.md`)

This repository (`@pixerate/editor`) is a multi-package monorepo containing UI-agnostic core libraries, React bindings, and Svelte bindings for rich text and prompt media editing.

All AI coding assistants (including Antigravity, Claude, Cursor, Copilot) and human contributors **must strictly follow these rules**.

---

## 1. How to Commit

### Conventional Commits
All commit messages must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```
<type>(<scope>): <short description>

[optional body]

[optional footer(s)]
```

#### Allowed Types:
- `feat`: A new user-facing feature or API addition
- `fix`: A bug fix
- `refactor`: Code change that neither fixes a bug nor adds a feature
- `test`: Adding missing unit tests or correcting existing tests
- `docs`: Documentation updates only
- `chore`: Maintenance, dependency bumps, tooling updates
- `ci`: CI/CD workflow and release configuration updates

#### Allowed Scopes:
- `core`: Changes to `packages/core` (`@pixerate/editor`)
- `react`: Changes to `packages/react` (`@pixerate/editor-react`)
- `svelte`: Changes to `packages/svelte` (`@pixerate/editor-svelte`)
- `demo`: Changes to `apps/demo`
- `swift`: Changes to `packages/swift` and the root `Package.swift` (the Swift editors, #533)
- `monorepo`: Root configuration, pnpm workspace, changesets

#### Examples:
```bash
git commit -m "feat(core): add nested cycle detection for template recursion"
git commit -m "fix(react): resolve caret reset issue during controlled input update"
git commit -m "test(svelte): verify reactive editable toggle in EditableTextNodeEditor"
```

### Changeset Requirement
Whenever modifying code in `packages/core`, `packages/react`, or `packages/svelte` that affects package consumers, **you must include a changeset**:

```bash
pnpm changeset
```

Select the affected packages, choose the appropriate bump level (`patch`, `minor`, `major`), and provide a clear summary of the changes. Never push library code changes without a changeset file in `.changeset/`.

Swift changes bump `@pixerate/swift` (the private `packages/swift/package.json`). When its version changes, the release workflow tags the release commit `v<version>`, which is what SwiftPM resolves (`from: "0.2.0"`). SwiftPM ignores any other tag prefix, so never add `swift-v…` tags.

---

## 2. Always Create Unit Tests

Testing is non-negotiable in this repository.

1. **Test-Driven / Verified First**: Before marking any task as complete, unit tests covering the modified or added code **must be written and passing**.
2. **Every Grammar Token Rule**: Any new token pattern, variable syntax, or instruction delimiter added to `packages/core/src/grammar` must have comprehensive tests in `packages/core/tests/grammar.test.ts`.
3. **Every Serializer**: Any change to HTML escaping, paragraph unwrapping, or clipboard parsing must have tests in `packages/core/tests/serializers.test.ts`.
4. **Run Tests Locally**: Always run:
   ```bash
   pnpm test
   ```
   Ensure all package test suites pass with 0 errors before staging or committing changes.

---

## 3. Mandatory Cross-Framework Feature Parity

Our core value proposition is **parity across JavaScript, React, and Svelte**:

1. **No Framework Favoritism**: If an extension, command, parser, or visual capability is added to `@pixerate/editor-react`, equivalent functionality **must** simultaneously be implemented or exposed in `@pixerate/editor-svelte` and `@pixerate/editor` (where applicable).
2. **Core Logic Belongs in `@pixerate/editor`**:
   - Token regexes, parsing ASTs, recursive resolution, and sourcemapping **must live only in `@pixerate/editor`**.
   - Do **NOT** duplicate tokenizer or resolution logic inside `@pixerate/editor-react` or `@pixerate/editor-svelte`. They must import it from `@pixerate/editor`.
3. **Consumer Parity Check**:
   - Ensure the React package (`@pixerate/editor-react`) maintains full backwards compatibility with `usePromptEditor` options, milestone tracking, and clipboard handling.
   - Ensure the Svelte package (`@pixerate/editor-svelte`) maintains full backwards compatibility with `EditableTextNodeEditor` props, bubble menus, and reactive store behaviors.
4. **The Parity Test**: The feature matrix lives in `parity/features.json`; the README "Feature parity" section and the demo's parity tab are generated from it (`node scripts/parity.mjs`). When you add or change a feature, add or update its row there, run the script, and make sure no cell in the React, Svelte or Swift column is left behind, and that the feature has an agent path (see section 4). `tests/parity-manifest.test.ts` fails when the generated files are stale or a cell names a component, hook, factory or type its package does not export.
5. **Swift parity (#533)**: The native Swift editors in `packages/swift` are a second implementation of the core, checked against what the TypeScript core does, not a binding to it. The TypeScript core stays the executable specification:
   - **Contracts are generated, never edited.** `@pixerate/conformance` holds each domain's contracts (`pnpm contracts`) and recorded scenarios (`pnpm conformance:record`); Swift sources generated from them live in `packages/swift/Sources/*/Generated/`. After changing a tool, command, UI table or document format, rebuild the core, rerun the generators and commit the diff. Core tests and the Swift CI job fail when any of them is stale.
   - **Every tool has a scenario.** A domain's scenario test fails when one of its tools is not called by any scenario, so a new tool needs a scenario in the same change.
   - **A change to a ported domain ships its Swift in the same PR**, or marks each scenario it breaks with `"skip": { "swift": "<what is missing> (#<issue>)" }` and opens that issue. Skips are visible debt: the Swift test run reports them, and they are removed as the Swift catches up. `packages/swift/README.md` lists which domains are ported.
   - **Swift matches results, documents and pixels.** Tool results and error messages compare exactly after normalization; pixels within each snapshot's `maxDelta` / `meanDelta`. Port numeric code with `Double` first; add SIMD or `Float` fast paths only behind those tolerances.

---

## 4. Agent Interactions Are First-Class Citizens

AI agents are users of this library in the same way that people at a keyboard are. Every capability must work equally well for both. An agent tool is never something to add later.

1. **Ship the agent path with the feature**: Any user-facing capability, in any package, must be reachable by an agent in the same change. Expose it through a tool provider (`AgentToolProvider` registered in a `ToolRegistry`) or through a command with a `params` JSON Schema (`CommandRegistry` → `createCommandToolProvider`). A feature that only has a UI is incomplete.
2. **Design tools for a model, not for a function signature**:
   - **One tool per operation.** Do not add catch-all tools with an `operation` enum and a loose bag of optional arguments. Each tool gets a strict `inputSchema` with `required` and `additionalProperties: false`.
   - **Describe everything.** Every tool has a `title`, a `description` saying what it does and what it returns, and all four annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). Every argument has a `description` with units and defaults.
   - **Close the loop.** Write tools take ids or positions that a read tool returns (e.g. `find_text` → `replace_range`). Write tools return what they created or changed (new ids, the resulting range or value), so the agent never has to guess or re-read the whole state.
   - **Fail usefully.** Validate inputs against the current state (unknown ids, out-of-range positions, read-only targets) before changing anything. Throw errors that say what is wrong and how to fix it. They become `isError` tool results the model can act on. Never apply part of a change and then fail silently.
   - **One user action = one undo step.** Bulk tools (`set_range`, `replace_text`) apply as a single history entry. Side effects that cost money or can't be reversed take an idempotency key.
   - **Respect state.** Read-only or disabled surfaces still expose their read tools and hide or refuse their write tools, with the reason.
3. **Keep the tool layer dependency-free**: `ToolRegistry`, `validateJsonSchema`, the static tool definitions and `createMcpServer` live in `packages/core/src/tools` and must not import TipTap, ProseMirror, dagre or any framework (`pnpm lint` via `eslint.config.mjs` and `tests/entry-isolation.test.ts` enforce this). Providers that need those live next to their feature or in `src/agent`.
4. **Parity applies to agents too**: React and Svelte expose providers through `useAgentToolProvider`. The demo tab for a feature must register its providers so they show in its agent-tools panel.
5. **Test it like a user would**: Every new tool needs tests that call it through `ToolRegistry.callTool` with valid and invalid arguments and check the result shape and error messages. Add new providers to the conformance test in `packages/core/tests/command-tools.test.ts`. It fails when a tool is missing a title, an annotation, or an argument description.
6. **Keep the domain's agent skills current**: Each editor domain ships a **reference skill** at `packages/core/skills/<skill>/SKILL.md` (see [`packages/core/skills/README.md`](./packages/core/skills/README.md)) that tells a model when and how to use each of its tools and the best practice of the domain. Some jobs also have a **workflow skill** (`pixerate-<editor>-<job>`), which covers that job from start to finish on the reference skill's tools. A tool or workflow is not done until its skills are updated in the same change:
   - **New, renamed or removed tool or command**: add, rename or remove its row in the skill's tool table (first cell is the backticked name), saying when to use it, what it returns, and what to call before or after.
   - **New workflow or changed best practice** (a new batch or check tool, a better default, a new import / export path): update the skill's working method, best practices and pitfalls, not only the table.
   - **New tool provider, command factory or editor domain**: map it in `expectedBySkill()` and `FACTORIES` in `packages/core/tests/agent-skills.test.ts`, and add a new skill directory (and a row in `skills/README.md`) for a new domain.
   - **Workflow skills built on the tools you changed**: each reference skill lists its workflow skills under `## Workflow skills`. When a new or changed tool changes the best way to do one of those jobs (a better selection method, a new check), update that workflow skill's method, decision table and `## Tools used`, and its evals if the outcome changes. A new workflow skill starts from `skills/WORKFLOW_TEMPLATE.md`, ships at least three evals in `evals/*.json`, and is mapped in `WORKFLOWS` in the test.
   - **Built-in brushes and brush facets**: adding or changing a preset in `packages/core/src/brushes/presets.ts`, or a new brush facet, follows [`.claude/skills/adding-brushes/SKILL.md`](./.claude/skills/adding-brushes/SKILL.md) (design it with the tools first, keep `family` true to the facets, regenerate the contracts, tell the brush skills, measure it with `packages/evals`).
   - `tests/agent-skills.test.ts` fails when a skill misses a tool, lists one that no longer exists, or a factory is unmapped, and when a workflow skill names a tool that does not exist or is missing from the README or its reference skill. `tests/agent-skill-evals.test.ts` proves each eval against its known-good solution. Neither can check advice, so reread the skills' prose whenever behaviour changes.

---

## 5. Maintain and Check the Gotchas

All agents and contributors must consult and maintain the gotchas: one file per gotcha in [`gotchas/`](./gotchas/), as [`GOTCHAS.md`](./GOTCHAS.md) explains:

1. **Check Before Starting Work**: Always search `gotchas/` (`grep -ril <term> gotchas/`) before beginning any task to be aware of known issues, framework quirks, and existing workarounds in the codebase.
2. **Populate with New Findings**: Whenever you encounter, diagnose, or resolve a tricky bug, pitfall, unexpected behavior, or framework-specific edge case (e.g., ProseMirror, React, Svelte, Tailwind, or bundling quirks), document it in a new file in `gotchas/<module>/`. Never add entries to `GOTCHAS.md` itself: a shared list made every pull request conflict with the others.
3. **Include Solutions and Workarounds**: Every entry must clearly describe:
   - **Issue / Symptom**: What goes wrong.
   - **Root Cause**: Why it occurs.
   - **Solution / Workaround**: How to fix it or work around it safely.

---

## 6. Build and Verification Checklist

Before pushing changes:
```bash
# 0. Lint import boundaries and SwiftUI preview rules
pnpm lint

# 1. Typecheck and build all workspace packages
pnpm build

# 2. Run all unit tests
pnpm test

# 3. Verify demo app compiles and runs
pnpm --filter demo build

# 4. Check that new capabilities have agent tools (section 4), with tests,
#    and that the domain's packages/core/skills/<skill>/SKILL.md describes them

# 5. Contracts, scenarios and generated Swift are current (section 3.5), after the build
node scripts/export-contracts.mjs --check
node scripts/record-conformance.mjs --check

# 6. Swift builds and passes (macOS; CI also builds for the iOS simulator)
swift build
swift test

# 7. Record any newly discovered pitfalls or workarounds as new files in gotchas/
```

## 7. Build Output and Disk Space

Parallel agent sessions each work in their own checkout, and this repo's caches don't clean themselves up. A busy worktree reaches about 5 GB, and several at once have filled the disk.

1. **Clear Vitest's module cache when you finish**: Vitest's `fsModuleCache` (on by default) writes transformed modules to `node_modules/.vitest-cache` and never removes old ones, so it grows with every edit-and-test cycle (2.6–3.5 GB in an active worktree). Before ending a task, run:
   ```bash
   pnpm exec vitest --clearCache
   ```
   The next run rebuilds it.
2. **Delete the Swift build when you finish**: `swift build` / `swift test` leave 1.4–1.7 GB in `.build`. Delete it (`rm -rf .build`) at the end of a task unless the user is running something from it. Use the default `.build`, and don't add a new `--scratch-path` for each attempt.
3. **Don't install a second copy of dependencies**: `pnpm install` clones packages from the shared pnpm store, so `node_modules` itself costs little. Don't switch to `npm install` or `node-linker=hoisted`, which copy every package into each checkout.

## SwiftUI Dynamic Previews
When adding or modifying SwiftUI `View`s, include Xcode dynamic previews per [Previews in Xcode](https://developer.apple.com/documentation/swiftui/previews-in-xcode) (`pnpm lint` enforces `#Preview` over `PreviewProvider`, `@Previewable` instead of `.constant(...)`, and `@available` targets via `.swiftlint.yml` and `scripts/lint-swift.mjs`):
- Use the `#Preview` macro (not legacy `PreviewProvider`).
- Use `@Previewable` with `@State` / `@Bindable` for interactive bindings instead of `.constant(...)` or custom wrapper structs.
- Use `PreviewModifier` for shared preview environments/dependencies, and `#Preview(traits:)` or `#Preview(arguments:)` to cover key states and layout variants.
- The Swift packages target macOS 14 / iOS 17, but `PreviewModifier` (and `.modifier(...)` traits) needs macOS 15 / iOS 18 and `#Preview(arguments:)` needs macOS 27 / iOS 26: mark such previews `@available(macOS 15, iOS 18, *)` (or `@available(macOS 27, iOS 26, *)`) so the package still builds for its deployment targets.
