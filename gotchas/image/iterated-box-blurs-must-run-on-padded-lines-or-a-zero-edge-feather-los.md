# [core/image-editor] Iterated Box Blurs Must Run on Padded Lines, or a Zero-Edge Feather Loses Mass

- **Issue / Symptom**: Feathering a selection with a large radius (the three-box-pass Gaussian used above σ 8) was up to 0.18 off a direct Gaussian next to the image border; the direct kernel below σ 8 matched to 1/255.
- **Root Cause**: "Zero beyond the image" means one convolution of the zero-padded signal. Running each box pass on the clipped line throws away the coverage the previous pass spread outside the image, so every pass loses more of it at the edges.
- **Solution / Workaround**: `gaussianBlur` (`selection/modify.ts`) runs the three passes on a line padded by the passes' total radius (zeros, or replicated ends for `clamp`) and only crops at the end. The remaining difference (≤ 0.03) is the box approximation itself; `tests/image-editor-selection.test.ts` checks both regimes against a direct Gaussian and that the cost does not grow with the radius.
