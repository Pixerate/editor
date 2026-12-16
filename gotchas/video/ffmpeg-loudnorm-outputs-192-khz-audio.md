# [core/video-editor] ffmpeg `loudnorm` Outputs 192 kHz Audio

- **Issue / Symptom**: A normalised export came out with 192 kHz sound, much larger than it should be, and some players or encoders refuse that rate.
- **Root Cause**: `loudnorm` upsamples to 192 kHz internally so it can measure true peaks, and it passes that rate on to whatever follows it in the graph.
- **Solution / Workaround**: Always follow it with `aresample=48000`, as `loudnormFilter` in `export.ts` does. Two-pass normalisation also needs the measuring pass to use the same target (`I`, `TP`, `LRA`) as the second pass; `toVideoLoudnessMeasure` takes the same `loudness` option for that reason.
