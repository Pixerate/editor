# [react|svelte/animation-editor] A Panel's Own Error Hides the Controller's Newer One

- **Issue / Symptom**: A panel showed "Effect needs a target…" (its own validation message) after a later edit was refused by the controller, so the newer, real reason never appeared.
- **Root Cause**: The panels show `localError ?? state.error`. A local message set before the refusal is never cleared, so it keeps winning.
- **Solution / Workaround**: Store the local message with the controller's `revision` at the time and show it only while `state.revision` is unchanged. Any change to the editor, including a refusal (which bumps the revision), hands the line back to `state.error`.
