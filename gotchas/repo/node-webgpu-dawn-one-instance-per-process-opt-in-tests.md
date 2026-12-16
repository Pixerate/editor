# [core/tests] Node WebGPU (Dawn): One Instance per Process, Opt-In Tests
- **Issue / Symptom**: The GPU bench crashed the vitest worker with SIGSEGV.
- **Root Cause**: Each test called the `webgpu` package's `create()`, making a new Dawn instance per test.
- **Solution / Workaround**: Create the provider once per file and reuse it. The package is ~140 MB and CI has no GPU, so it is not a dependency: GPU tests run when `WET_GPU` names a local install (`WET_GPU=/path/to/node_modules/webgpu`); without it only the capability checks run.
