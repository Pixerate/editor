# [swift] Swift `String` Keys Merge NFC and NFD Spellings That JS Keeps Apart

- **Issue / Symptom**: An archive with both `é.txt` (NFC) and `é.txt` (NFD) had one entry in Swift's lookup; `uniqueStrings` dropped one of two unsupported-feature names that differ only by normalisation.
- **Root Cause**: Swift `String` equality and hashing use canonical equivalence; a JS `Map` or `Set` compares UTF-16 code units. See also "`String.contains`, `hasPrefix` and `replacingOccurrences` Compare Characters".
- **Solution / Workaround**: Key ported `Map`s and `Set`s of text that comes from files or users by `JSKey` (`PixerateCore/JSString.swift`), which hashes code units: ZIP `byName`, the Office reader's relationships and seen parts, `uniqueStrings`, open-file names. Other chart sets (link node names, tree names, map regions) still use `String` keys.
