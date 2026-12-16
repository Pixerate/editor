# [core/video-editor] Loudness Cannot Be Measured From Min / Max Peaks

- **Issue / Symptom**: Loudness worked out from the waveform peaks the editor already keeps does not match LUFS meters: a sine and a square wave at the same peak read the same.
- **Root Cause**: LUFS (ITU-R BS.1770) is a gated mean of K-weighted energy over 400 ms blocks. Peaks keep only the extremes of each block, which says nothing about energy or frequency weighting.
- **Solution / Workaround**: `buildVideoAudioPeaks` also stores the K-weighted mean square per 100 ms hop (`peaks.loudness`, from the decoded samples it already has). `videoAudioLoudness` gates any stretch of it into LUFS. Peaks built by older code or by a host without `loudness` make the loudness tools fail with a message saying to rebuild them. Tests check a full-scale 997 Hz sine at -3.0 LUFS.
