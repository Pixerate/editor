# [core/paint-editor] A Mixer Brush Preset With a Low Load Runs Dry in a Few Dozen Dabs

- **Issue / Symptom**: The paint editor's Mixer Brush preset painted a short smear at the start of a stroke and then nothing.
- **Root Cause**: The shared Mixer Brush drains its reservoir by `MIXER_DRAIN × (1 − load)` per dab (photocraft's model). At `load` 0.5 that is 4 % a dab, so after 50 dabs (about 100 px of a 30 px brush at 0.08 spacing) 13 % is left.
- **Solution / Workaround**: The preset uses `load` 0.95 and spacing 0.1. Lower loads are right for a brush that should run out (oil paint loading), not for a general mixer. Blender and smudge have no reservoir (`loadsColor: false`), so load does not matter for them.
