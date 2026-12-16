# [core/tests] Undestroyed TipTap Editors Crash Later Test Files ("document is not defined")

- **Issue / Symptom**: The full test run reported an unhandled `ReferenceError: document is not defined` from `prosemirror-view`'s `DOMObserver.flush`, attributed to `chart-node.test.ts`, while that file passed on its own.
- **Root Cause**: Editors created in a test and never destroyed keep ProseMirror's DOM observer timers. Under load, a timer fires after the file's jsdom environment is torn down.
- **Solution / Workaround**: Destroy every editor a test creates. `chart-node.test.ts` tracks them in an `afterEach`. The same leak failed the Release job after #1036 (attributed to `citation-tools.test.ts`, with every test passing): a passing run in CI doesn't prove a file is clean, so copy the `editors` array and `afterEach(() => editors.splice(0).forEach((e) => e.destroy()))` into any new jsdom test that makes editors.
