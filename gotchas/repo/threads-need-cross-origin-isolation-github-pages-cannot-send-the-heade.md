# [core|demo/paint] Threads Need Cross-Origin Isolation; GitHub Pages Cannot Send the Headers

- **Issue / Symptom**: In the deployed demo wet paint runs on one thread and the Wet panel says why; locally it uses every core.
- **Root Cause**: Shared wasm memory needs `SharedArrayBuffer`, which browsers give only to cross-origin isolated pages (`Cross-Origin-Opener-Policy: same-origin` plus `Cross-Origin-Embedder-Policy: require-corp` or `credentialless`). GitHub Pages cannot set response headers.
- **Solution / Workaround**: The demo's Vite dev and preview servers send COOP `same-origin` and COEP `credentialless` (which, unlike `require-corp`, still loads cross-origin images without CORP headers). Without isolation the world steps on one thread (wasm SIMD, about 1/8 the speed on a 10-core machine) and `wetSupport().message` explains how to turn threads on. Results are identical either way.
