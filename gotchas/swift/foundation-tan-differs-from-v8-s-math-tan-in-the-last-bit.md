# [swift] `Foundation.tan` Differs From V8's `Math.tan` in the Last Bit

- **Issue / Symptom**: A transformed rectangle with radii in a vector mask saved handles one ulp away from the TS core (`6.895430500338413` against `6.8954305003384135`).
- **Root Cause**: V8 computes `Math.tan` with fdlibm's `__kernel_tan` (with fused multiply-adds, as clang builds it on arm64); the platform's `tan` rounds differently, for example at π/8, which every 90° live corner uses.
- **Solution / Workaround**: Use `JS.tan` (`PixerateRaster/JSMath.swift`, bit-exact with Node on 20 000 random arguments). `PixerateVector`'s `Corners.swift` still calls `Foundation.tan` for smoothed and round corners; switch it when a vector scenario needs exact corner handles.
