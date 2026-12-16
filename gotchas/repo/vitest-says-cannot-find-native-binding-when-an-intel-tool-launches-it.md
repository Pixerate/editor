# [monorepo] Vitest Says "Cannot find native binding" When an Intel Tool Launches It on Apple Silicon

- **Issue / Symptom**: `vitest run` fails at startup with `Cannot find native binding … Cannot find module '@rolldown/binding-wasm32-wasi'`, although `@rolldown/binding-darwin-arm64` is installed and loads in plain `node`.
- **Root Cause**: A process started by an x86_64 binary (for example an Intel Homebrew `/usr/local/bin/timeout` wrapped around the command) runs a universal `node` under Rosetta, so `process.arch` is `x64` and rolldown looks only for the x64 and WASI bindings.
- **Solution / Workaround**: Run vitest directly (or under `arch -arm64`), not through an Intel wrapper. Check with `<wrapper> node -p process.arch`.
