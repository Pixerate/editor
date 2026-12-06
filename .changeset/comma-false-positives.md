---
"@pixerate/swift": patch
"@pixerate/editor": patch
---

Text mechanics: stop the comma checks firing on correct text. An opening "However" before a pronoun or an -ly word ("However you look at it", "However strongly you feel") and an opening "Yes" before anything but a short list of followers ("Yes votes won") keep no comma, and neither do "Oh no", "Sam thanks you" or "Management thanks everyone". Greeting and direct-address commas ("Hi, Sam", "Thanks, John") now wait for the word after the name and skip titles ("Hey Jude is a song", "Good Luck Charms are", "Hello World", "Welcome Home") and headings. The clause commas before and, or, for and so skip a participle that modifies the noun before it ("the families affected by the fire"), "so" meaning "so that" ("so I could leave early") and an infinitive with an adverb ("to quickly get started").
