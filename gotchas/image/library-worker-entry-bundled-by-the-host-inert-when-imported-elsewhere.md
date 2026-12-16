# [core/image-editor] Library Worker Entry: Bundled by the Host, Inert When Imported Elsewhere

- **Issue / Symptom**: The algorithms the selection worker needs import many modules, so the `Function.prototype.toString` Blob trick used for the wet-paint worker can't build it. Also, `check:packages` imports every subpath in Node, where a worker entry that set `self.onmessage` would fail.
- **Root Cause**: A worker made from one function's source contains only that function. Node has no `self`.
- **Solution / Workaround**: `@pixerate/editor/image-editor/selection-worker` is a normal package entry that the host bundles as a worker, for example `import SelectionWorker from '…/selection-worker?worker'` in Vite. It starts only when `self` exists, `window` doesn't, and `self.postMessage` is a function, so importing it anywhere else does nothing. `SelectionWorkerLike` types its event handlers loosely so a DOM `Worker` fits without a cast.
