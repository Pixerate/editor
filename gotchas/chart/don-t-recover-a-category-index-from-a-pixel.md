# [core/chart] Don't Recover a Category Index From a Pixel

- **Issue / Symptom**: With `xAxis.reverse`, stacked areas filled down to the wrong series' baseline.
- **Root Cause**: The area layout turned each point's x pixel back into a category index (`(c - catStart) / band - 0.5`), which assumes categories run left to right.
- **Solution / Workaround**: Points carry their index (`Pt.i`) and everything maps index → pixel through `catCenter(i)` (which handles reversing, and fractional indexes for trendlines). Never invert pixels to find data.
