# [core/vector] Distortion Brush Strokes Re-Apply From The Stroke's Start, Not Dab By Dab

- **Issue / Symptom**: Smudging back and forth made outlines heavy with anchors and slow, and a smudge stopped working once it had pulled the outline beyond the path's first bounds.
- **Root Cause**: Re-fitting the curves after every dab (`mapBezierPath`) adds anchors each time. A dab whose reach was tested against the path's original bounds skipped points earlier dabs had dragged out.
- **Solution / Workaround**: The drag keeps the document from the stroke's start and every dab. Each move recomputes `distortVectorPath(base, mode, dabs)`, which composes all the dab maps into one map and re-fits once. The reach test grows the bounds by how far the earlier dabs can have moved points.
