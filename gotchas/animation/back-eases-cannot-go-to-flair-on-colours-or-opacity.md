# [core/animation-editor] Back Eases Cannot Go to Flair on Colours or Opacity

- **Issue / Symptom**: Writing an overshooting cubic-bezier (`ease-out-back`, `ease-in-back`, any curve with `y1` or `y2` outside 0–1) as a Flair `ease` tuple on a `fill` / `stroke` change would make Flair produce invalid hex colours, and on opacity or draw-on it would disagree with the editor.
- **Root Cause**: Flair's `lerpAttr` blends hex channels with the eased progress unclamped, so a progress past 1 or below 0 gives channel values outside 0–255. The editor clamps opacity and draw-on to 0–1 when it evaluates them.
- **Solution / Workaround**: `toFlairSvgMotion` only writes an overshooting curve on channels that extrapolate the same in both (transforms and the camera `view`); elsewhere it samples. Curves that stay in 0–1 (`ease-in`, `ease`, …) are written as tuples on every channel.
