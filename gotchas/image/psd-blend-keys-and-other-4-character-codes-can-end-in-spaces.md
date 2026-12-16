# [core/image-editor] PSD Blend Keys and Other 4-Character Codes Can End in Spaces

- **Issue / Symptom**: An exported PSD with a Multiply layer could not be reopened: "Unexpected end of data reading a 32768-byte section". Every byte after the blend mode was shifted by one.
- **Root Cause**: Photoshop's keys are always 4 bytes, and several end in a space (`mul `, `div `, `hue `, `sat `, `lum `, and descriptor keys like `Rd  `, `Bl  `). The map had `mul` without the space, so the record was 1 byte short.
- **Solution / Workaround**: Keep the spaces in every key table. `writeLayerRecord` now refuses a blend key that is not 4 characters, so a typo fails at export with the key named.
