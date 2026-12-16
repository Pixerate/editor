# [core/paint] A Gradient Stroke's Colour Lags Half a Tip Behind the Pen
- **Issue / Symptom**: With gradient paint by distance, the colour at a pixel was that of a dab up to a radius behind, and tests sampling "the pixel at 100 px of travel" found a mixed colour.
- **Root Cause**: Build-up stops at the stroke's opacity ceiling: the first dab to reach a pixel lays most of its coverage, and later dabs only top up the antialiased edge. Each pixel's colour is the coverage-weighted mix of the dabs that added to it (`CoverageMap.colors`), as paint would be.
- **Solution / Workaround**: Expected: it is what a loaded brush does. Test colours half a tip ahead of the travel you mean, or check closeness, not exact bytes, at antialiased edges.
