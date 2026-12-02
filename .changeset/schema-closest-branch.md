---
"@pixerate/editor": patch
"@pixerate/swift": patch
---

Tool argument errors explain a failed `anyOf` / `oneOf` with the branch made for the value's type (then the one with the fewest errors), so a bad object gets the object branch's errors (`/paint/type Expected one of "color", got "bogus"`) instead of `Expected string`. The Swift validator matches.
