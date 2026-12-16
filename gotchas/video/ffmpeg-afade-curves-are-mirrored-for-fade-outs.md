# [core/video-editor] ffmpeg `afade` Curves Are Mirrored for Fade-Outs

- **Issue / Symptom**: Exponential fade-outs sounded different in the browser preview and in the ffmpeg export.
- **Root Cause**: `afade=t=out` applies the curve to the time *remaining*, gain = f(1 − progress); it does not flip the curve upside down to 1 − f(progress). For `cub`, a fade-out drops fast at first and then tails off.
- **Solution / Workaround**: `videoFadeCurveGain` takes the fraction left for a fade out, as ffmpeg does. The curve formulas were measured from ffmpeg itself (`tri`, `qsin`, `hsin`, `cub`, `ipar`), and `tests/video-editor-ffmpeg.test.ts` compares the rendered levels with `videoFrameAt`. When adding a curve, measure ffmpeg's version before writing the formula.
