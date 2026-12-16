# [core/style] A Style Fix Tool Missing From the Annotations Conformance Test Ships Mismatched Titles

- **Issue / Symptom**: `check_generation_style` shipped with `annotations.title` "Check a generation request" while its tool title said "... against the house style". Nothing failed until the provider was added to `tests/command-tools.test.ts`.
- **Root Cause**: `agent-skills.test.ts` only checks that a skill documents each tool; the title and annotation checks run only on the providers `command-tools.test.ts` registers, and the #779 domain providers were never added there.
- **Solution / Workaround**: Register every new `create<Domain>StyleToolProvider` in the house-style block of `command-tools.test.ts` (it now holds all fifteen), and keep `annotations.title` equal to the tool `title`.
