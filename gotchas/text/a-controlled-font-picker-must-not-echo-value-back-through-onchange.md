# [react|svelte/typography] A Controlled Font Picker Must Not Echo `value` Back Through `onChange`

- **Issue / Symptom**: Passing a new `value` to `FontPicker` called `onChange` with the same value, which a parent that normalises values can turn into a render loop; and a parent passing its own `model` never heard about changes made through that model (UI or agent tools), because the model's constructor `onChange` belonged to whoever created it.
- **Root Cause**: Both changes went through one notification path.
- **Solution / Workaround**: `FontPickerModel.setValue` (used for controlled updates) only updates state; user and agent changes go through `commit`, which calls `onValueChange` listeners. The React hook and the Svelte component subscribe with `onValueChange` (always calling the latest callback), so a shared model also reports agent edits made with `createFontPickerToolProvider`.
