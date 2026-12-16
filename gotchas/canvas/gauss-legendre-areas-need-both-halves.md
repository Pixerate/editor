# [core/canvas] Gauss–Legendre Areas Need Both Halves

- **Issue / Symptom**: Exact Bézier areas (lines and curves) came out twice too large next to the shoelace formula.
- **Root Cause**: The area is `½ ∫ (x y′ − y x′) dt`, and mapping Gauss–Legendre nodes from `[-1, 1]` onto `[0, 1]` contributes another `½`. A line's term `x0 y1 − x1 y0` is already the integral, so it needs only the first `½`.
- **Solution / Workaround**: `segmentAreaTerm` divides the 3-point Gauss–Legendre sum (exact for the degree-5 integrand of a cubic) by 4 and the line term by 2; tests compare `bezierPathSignedArea` of rectangles and quadratics with closed forms.
