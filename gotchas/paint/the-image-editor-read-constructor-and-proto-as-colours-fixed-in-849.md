# [core|swift/paint] The Image Editor Read `constructor` and `__proto__` as Colours (Fixed in #849)

- **Issue / Symptom**: A shape layer filled with `"constructor"` or a type layer style with `color: "Constructor"` passed the image editor's checks (its hex became `#function Object() { [native code] }`); annotations with those colours stayed annotations only because `parseEffectColor` then refused the hex.
- **Root Cause**: `parseCssColor` in `image-editor/layers/css-color.ts` looked the lowercased text up in a plain object (`NAMED[text]`), which also finds inherited `Object.prototype` members (see the `Object.prototype` entry below).
- **Solution / Workaround**: `parseCssColor` only reads own names (`Object.hasOwn(NAMED, text)`), so those names are refused like any other unknown colour; Swift's `imageCssColor` dropped its two special cases, and `document-load-vector-layers` records the refusals. Any lookup table keyed by text from a document needs `Object.hasOwn` or a `Map`.
