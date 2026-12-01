---
"@pixerate/editor": minor
"@pixerate/editor-svelte": minor
"@pixerate/editor-react": minor
---

Add `isEditorElementActive` in `@pixerate/editor`, so host apps can tell whether the user is typing in an editor or text field without querying `.ProseMirror` themselves. A read-only editor does not count. Add a SvelteKit `beforeNavigate` adapter to `createNavigationGuard`, and an `intercept(url)` for router guards to `useNavigationGuard`. After `confirmLeave()`, both guards let only the confirmed URL through, once, through the new core `createNavigationBypass`. Return the router's promise from `onNavigate` to end that allowance when the navigation settles. Tab closes stay guarded throughout.
