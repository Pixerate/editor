# [core|svelte/panel-layout] A Tucked Panel Measures Its Handle, Not Its Panel

- **Issue / Symptom**: Taking a tucked panel out put it in the wrong place and at the wrong size, and the default column put other panels on top of it.
- **Root Cause**: While tucked, the panel renders as a small handle, so its `ResizeObserver` reports the handle's size. Stored as the panel's size, that small size was then used to place the panel when it came out and to stack the column.
- **Solution / Workaround**: `measure(id, size, { tucked: true })` keeps handle sizes in their own table, and frames use them only while tucked. `untuck`, snapping and stacking always use the full panel size. `FloatingPanel` passes `tucked` from what it is rendering.
