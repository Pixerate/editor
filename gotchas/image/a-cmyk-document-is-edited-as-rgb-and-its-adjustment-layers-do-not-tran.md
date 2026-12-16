# [core/image-editor] A CMYK Document Is Edited as RGB, and Its Adjustment Layers Do Not Translate

- **Issue / Symptom**: A Curves layer that looked right in a CMYK document looked different when the exported CMYK PSD was opened in Photoshop.
- **Root Cause**: Pixels are always RGB in the working space here; CMYK mode only changes the viewport (a soft proof through the CMYK profile) and what `toPsd` writes (pixels separated through the profile, stored inverted with 255 = no ink). Adjustment layers are written with their RGB parameters, and Photoshop applies them to the C, M, Y and K channels of a CMYK file.
- **Solution / Workaround**: `toPsd` warns when a CMYK or Lab file has visible adjustment layers. Merge or flatten them first when the file must look the same in Photoshop. Out-of-gamut RGB colours clip in the separation, so check them with Proof Setup's gamut warning (and test colours in gamut: saturated sRGB blues are not).
