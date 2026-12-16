# [swift] `Data(base64Encoded:)` Rejects Unpadded Base64 That `atob` Accepts

- **Issue / Symptom**: The Swift chart conformance host silently dropped setup files whose base64 had a `data:` prefix, line breaks or no `=` padding; the TS host decodes them.
- **Root Cause**: `atob` is the forgiving-base64 decode (white space ignored, padding optional); Foundation requires padding.
- **Solution / Workaround**: `jsAtob` and `jsDecodeBase64DataUrl` (`PixerateCore/JSString.swift`) implement it; the conformance host and the Office chart tools use them, and the host throws `The string to be decoded is not correctly encoded.` where `atob` throws (`office-base64-forms` scenario).
