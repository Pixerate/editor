# [react] jsdom Cannot Build a Blob From Node's Typed Arrays

- **Issue / Symptom**: "Cannot read properties of undefined (reading '_buffer')" when the LayersPanel's Export PSD ran in a jsdom test.
- **Root Cause**: Vitest's jsdom environment gives `Blob` from jsdom but `Uint8Array` from Node, and jsdom's Blob only accepts its own realm's buffers. `URL.createObjectURL` exists (it is Node's), so `downloadPsd` took the browser branch.
- **Solution / Workaround**: In tests, set `URL.createObjectURL` to `undefined` around the click so `downloadPsd` skips the download and only returns the warnings, then restore it. Browsers are unaffected.
