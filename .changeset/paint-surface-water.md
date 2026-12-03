---
'@pixerate/editor': minor
'@pixerate/swift': minor
---

Surface water (#962): `set_surface` takes `water: { viscosity, evaporation }`, caps every wet layer (new ones too) runs under, so a slant, current or terrain moves paint visibly on a full-size sheet. The slanted easel, whirlpool basin and rolling hills surfaces now set thin, slow-drying water (0.08 / 0.15); paintings already on them keep the settings they saved. `get_wet_paint` reports `surfaceWater`; new surface sliders for both caps. Ported to Swift.
