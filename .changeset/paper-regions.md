---
"@pixerate/editor": minor
"@pixerate/conformance": minor
"@pixerate/swift": minor
---

Paper regions (#961): a paper can hold up to four regions, generated patterns (`patches`, `bands`, `speckle`) where the sheet has its own absorption, permeability, roughness, grain depth or colour. Wax resist, sized patches, gesso bands and glue specks. The wet kernels (TypeScript, WebAssembly, WebGPU, Swift, C and Metal) read each cell's differences from three new slot planes, which stay at zero without regions so existing paintings simulate bit for bit as before. Dry media and grain fills read the region's grain depth per pixel. Regions are saved with the paper and move with it when the canvas grows. Agents set them with `set_paper` `regions` and read the paper at a point with the new `sample_paper` tool.
