# [svelte] Input Bindings to a Member of a Nullable `$state` Object Throw After It Is Set to `null`

- **Issue / Symptom**: Closing the source form (`editing = null`) raised "Cannot read properties of null (reading 'form')" as an unhandled rejection from `bind:value={editing.form.title}`.
- **Root Cause**: Svelte's input binding reads its getter again in a microtask after the change that removed the `{#if editing}` block, when `editing` is already `null`.
- **Solution / Workaround**: Keep the bound object in its own non-null `$state` (`let form = $state(citationSourceToForm())`) and track whether the form is open separately (`editing = { id } | null`).
