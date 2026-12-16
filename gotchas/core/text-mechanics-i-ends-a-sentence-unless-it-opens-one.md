# [core/swift] Text Mechanics: "I." Ends a Sentence Unless It Opens One

- **Issue / Symptom**: Single-letter words followed by a full stop are initials ("J. Smith", "I. Asimov"), so splitting the line there gave the wrong closing sentence. But "It was I. Where did everyone go" needs the split, or it ends with a full stop.
- **Root Cause**: Only "I" is both a word and an initial, and an initial opens a name, so it is never far into the sentence.
- **Solution / Workaround**: `closingSentenceStart` treats "I." as a sentence end only when it is at least two characters into the current sentence. Any other single letter is still an initial. With no tagger, or one that returns only `other` (the iOS Simulator), the When/Where checks fall back to their closed word lists (`WH_PREPOSITIONS`, `WH_DETERMINERS`, `WH_MODIFIER_ADVERBS`). Test both fallbacks, as `TextMechanicsTests.swift` does.
