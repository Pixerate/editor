# [core/paint] Web Workers From a Library: `Function.prototype.toString` Needs a Self-Contained Function

- **Issue / Symptom**: A worker built from a function's source failed with "x is not defined" in a consumer's minified bundle.
- **Root Cause**: `toString()` gives only the function body; anything it refers to outside itself (an imported constant, a helper) is not in the worker.
- **Solution / Workaround**: `wetWorkerMain` uses nothing outside its own body: every address and size arrives in the `init` message, and the kernel (halo exchange included) is in the wasm module. The pool runs it from a Blob URL, so hosts serve no extra file. CSPs that forbid `blob:` workers make the pool fail, and the world falls back to one thread with a warning.
