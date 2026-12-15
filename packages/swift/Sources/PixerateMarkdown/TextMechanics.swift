import Foundation
#if canImport(NaturalLanguage)
import NaturalLanguage
#endif

// Text mechanics (#892): the small, certain fixes a writer expects as they type, over Markdown
// source. A port of `packages/core/src/tools/text-mechanics.ts`, which is the specification:
// `@pixerate/conformance` (`domains/text-mechanics`) holds typing scenarios recorded from it, and
// this port must leave the same text with the same checks. Where the TypeScript reads a light
// prose map of the source, this reads `MarkdownDocument`. Positions are UTF-16 offsets.

/// One kind of fix, with its own switch and its own learning.
public enum TextMechanicsCheck: String, CaseIterable, Codable, Sendable {
    /// `i` → `I`, `i'm` → `I'm`.
    case pronounI = "pronoun-i"
    /// `dont` → `don't`; `its`, `id` and `ill` only when the tagger reads them as a contraction.
    case contractions
    /// A capital to start a sentence, a line, a heading or a paragraph.
    case sentenceCase = "sentence-case"
    /// A full stop or question mark at the end of a finished line of four or more words.
    case terminalPunctuation = "terminal-punctuation"
    /// `ok` → `OK`.
    case capitals
    /// A comma before "but" when it joins two clauses.
    case clauseComma = "clause-comma"
    /// A comma after a sentence-opening interjection, conjunctive adverb, or direct address.
    case openingComma = "opening-comma"
    /// A comma after a greeting before a name ("Hi, Sam").
    case greetingComma = "greeting-comma"
    /// A comma before "and" when it joins two clauses.
    case clauseCommaAnd = "clause-comma-and"
    /// A comma before "or" when it joins two clauses.
    case clauseCommaOr = "clause-comma-or"
    /// A comma before "so" when it joins two clauses.
    case clauseCommaSo = "clause-comma-so"
    /// A comma before "yet" when it joins two clauses.
    case clauseCommaYet = "clause-comma-yet"
    /// A comma before "for" when it joins two clauses.
    case clauseCommaFor = "clause-comma-for"
    /// Misspellings, as the host's spell checker corrects them.
    case spelling
    /// Straight quotes and apostrophes become curly in prose. Off unless turned on.
    case curlyQuotes = "curly-quotes"
    /// Dashes in prose: a spaced `--` becomes an en dash, `--` between words and `---` an em dash. Off unless turned on.
    case dashes
    /// `...` becomes an ellipsis in prose. Off unless turned on.
    case ellipses

    /// Typography changes what a Markdown source holds, so it runs only when the host turns it on.
    public var isOffByDefault: Bool { self == .curlyQuotes || self == .dashes || self == .ellipses }

    public var title: String {
        switch self {
        case .pronounI: return "Capital I"
        case .contractions: return "Apostrophes"
        case .sentenceCase: return "Capitals at the start of sentences"
        case .terminalPunctuation: return "Full stops and question marks"
        case .capitals: return "Capitals in OK"
        case .clauseComma: return "Commas before “but”"
        case .openingComma: return "Commas after opening words and names"
        case .greetingComma: return "Commas in greetings"
        case .clauseCommaAnd: return "Commas before “and”"
        case .clauseCommaOr: return "Commas before “or”"
        case .clauseCommaSo: return "Commas before “so”"
        case .clauseCommaYet: return "Commas before “yet”"
        case .clauseCommaFor: return "Commas before “for”"
        case .spelling: return "Spelling"
        case .curlyQuotes: return "Curly quotes"
        case .dashes: return "Dashes"
        case .ellipses: return "Ellipses"
        }
    }
}

/// Word classes the checks ask a tagger for.
public enum TextMechanicsWordClass: String, Codable, Sendable {
    case noun, verb, adjective, adverb, pronoun, determiner, preposition, conjunction, interjection, other
}

/// The words of a text with their classes (UTF-16 ranges), punctuation and spaces left out.
public typealias TextMechanicsTagger = (String) -> [(range: NSRange, tag: TextMechanicsWordClass)]

/// A spelling correction for the misspelt `word` at `range` in `text`, or nil.
public typealias TextMechanicsSpelling = (_ word: String, _ range: NSRange, _ text: String) -> String?

public struct TextMechanicsOptions {
    public enum Profile: String, Sendable {
        case prose
        /// A light touch for chat (Slack): no sentence capitals, full stops, `OK` or commas.
        case chat
    }

    public var profile: Profile
    /// Which checks run (default: all but the typography checks; `spelling` only with `spelling`).
    public var enabled: (TextMechanicsCheck) -> Bool
    /// For a newline boundary: whether Enter was pressed at the end of its line. Nil: what follows the newline decides.
    public var enterEndedLine: Bool?
    public var spelling: TextMechanicsSpelling?
    public var tagger: TextMechanicsTagger?

    public init(profile: Profile = .prose, enabled: @escaping (TextMechanicsCheck) -> Bool = { !$0.isOffByDefault }, enterEndedLine: Bool? = nil,
                spelling: TextMechanicsSpelling? = nil, tagger: TextMechanicsTagger? = nil) {
        self.profile = profile
        self.enabled = enabled
        self.enterEndedLine = enterEndedLine
        self.spelling = spelling
        self.tagger = tagger
    }
}

/// A fix: replace `range` with `replacement`.
public struct TextMechanicsEdit: Equatable, Sendable {
    public var range: NSRange
    public var replacement: String
    /// The checks it applies (a word can get an apostrophe and a capital at once).
    public var checks: [TextMechanicsCheck]

    public init(range: NSRange, replacement: String, checks: [TextMechanicsCheck]) {
        self.range = range
        self.replacement = replacement
        self.checks = checks
    }
}

public enum TextMechanics {
    // MARK: At a boundary

    /// The fixes to make after the character at `boundary` was typed (the caret is just after it):
    /// the word it ends, the words before it that the new word decides (`its`, `id`, `ill`, the
    /// comma before "but"), and the line's full stop or question mark when it's a newline.
    /// `document` is `text` parsed.
    public static func edits(at boundary: Int, in text: String, document: MarkdownDocument, options: TextMechanicsOptions = TextMechanicsOptions()) -> [TextMechanicsEdit] {
        let ns = text as NSString
        guard boundary >= 0, boundary < ns.length else { return [] }
        let typed = ns.character(at: boundary)
        guard isBoundary(typed) || typed == newline else { return [] }
        let chat = options.profile == .chat
        let on = { (check: TextMechanicsCheck) -> Bool in
            if check == .spelling, options.spelling == nil { return false }
            if chat, check.isOffByDefault { return false }
            return options.enabled(check)
        }

        let end = wordEnd(at: boundary, ns: ns)
        var start = end
        while start > 0, isWordCharacter(ns.character(at: start - 1)) { start -= 1 }
        let wordRange = NSRange(location: start, length: end - start)
        // A closing quote or bracket between a clause's last word and its stop still ends the
        // clause: `"How its found".`, `(how its done).`
        let quoted = isClauseStop(typed) ? wordBeforeClosingMarks(at: boundary, ns: ns) : nil
        if wordRange.length == 0, let quoted, !chat, on(.contractions), let tagger = options.tagger,
           isProse(quoted.range, ns: ns, document: document),
           let edit = itsBefore(word: quoted.text, at: quoted.range.location, typed: typed, ns: ns, document: document, tagger: tagger) {
            return [edit] + typography(at: boundary, ns: ns, document: document, skip: nil, on: on)
        }
        guard wordRange.length > 0, isProse(wordRange, ns: ns, document: document, chat: chat), !insideUnclosedSpan(before: start, ns: ns) else {
            return typography(at: boundary, ns: ns, document: document, skip: nil, on: on)
        }
        let word = ns.substring(with: wordRange)
        var edits: [TextMechanicsEdit] = []

        var replacement = word
        var checks: [TextMechanicsCheck] = []
        if let fixed = fixedWord(word, chat: chat, on: on) {
            replacement = fixed.word
            checks.append(fixed.check)
        } else if on(.spelling), let spelling = options.spelling, (word as NSString).length > 2,
                  !(chat && chatWords.contains(word.lowercased())),
                  !word.contains(where: { $0.isUppercase }) || word.first?.isUppercase == true && !word.dropFirst().contains(where: { $0.isUppercase }),
                  let corrected = spelling(word, wordRange, text), corrected != word, !corrected.contains(" "),
                  // In chat, a correction that only changes case ("lol" → "LOL") isn't one
                  !(chat && corrected.lowercased() == word.lowercased()) {
            replacement = corrected
            checks.append(.spelling)
        }
        if !chat, on(.sentenceCase),
           let first = replacement.unicodeScalars.first, CharacterSet.lowercaseLetters.contains(first),
           !replacement.dropFirst().contains(where: { $0.isUppercase }),
           startsSentence(at: start, ns: ns, document: document) {
            replacement = replacement.prefix(1).uppercased() + replacement.dropFirst()
            checks.append(.sentenceCase)
        }
        if !checks.isEmpty, replacement != word {
            edits.append(TextMechanicsEdit(range: wordRange, replacement: replacement, checks: checks))
        }
        if let tagger = options.tagger {
            if on(.contractions) {
                if let edit = itsBefore(word: quoted?.range.location == start ? quoted!.text : word, at: start, typed: typed, ns: ns, document: document, tagger: tagger) { edits.append(edit) }
                if let edit = pronounContractionBefore(word: word, at: start, ns: ns, document: document, tagger: tagger) { edits.append(edit) }
            }
            if !chat, on(.clauseComma), let edit = commaBeforeBut(word: word, at: start, ns: ns, document: document, tagger: tagger) {
                edits.append(edit)
            }
            if !chat, let edit = commaBeforeConjunction(word: word, at: start, ns: ns, document: document, tagger: tagger, on: on) {
                edits.append(edit)
            }
            if !chat, on(.openingComma), let edit = openingComma(word: word, at: start, ns: ns, document: document, tagger: tagger) {
                edits.append(edit)
            }
            if !chat, on(.greetingComma), let edit = greetingComma(word: word, at: start, ns: ns, document: document, tagger: tagger) {
                edits.append(edit)
            }
        }
        if typed == newline, !chat, on(.terminalPunctuation),
           let edit = terminalPunctuation(ns: ns, lineEnd: boundary, document: document, enterEndedLine: options.enterEndedLine, priorEdits: edits, tagger: options.tagger) {
            edits.append(edit)
        }
        // Curly apostrophes in what the fixes write, then quotes, dashes and ellipses around the word
        if on(.curlyQuotes) {
            for index in edits.indices {
                let curled = edits[index].replacement.replacingOccurrences(of: "'", with: "’")
                if curled != edits[index].replacement {
                    edits[index].replacement = curled
                    if !edits[index].checks.contains(.curlyQuotes) { edits[index].checks.append(.curlyQuotes) }
                }
            }
        }
        let rewritesWord = edits.contains { $0.range == wordRange }
        return edits + typography(at: boundary, ns: ns, document: document, skip: rewritesWord ? wordRange : nil, on: on)
    }

    /// Chat shorthand the spell checker leaves alone in the `chat` profile.
    public static let chatWords: Set<String> = [
        "ok", "okay", "kk", "lol", "lmao", "rofl", "haha", "hehe", "omg", "wtf", "brb", "btw", "idk", "ikr",
        "imo", "imho", "tbh", "ngl", "smh", "nvm", "pls", "plz", "thx", "ty", "tysm", "yw", "np", "jk", "fyi",
        "afaik", "iirc", "fwiw", "tldr", "icymi", "irl", "lgtm", "sgtm", "ack", "nack", "wip", "eta", "eod",
        "eow", "ooo", "pto", "wfh", "afk", "asap", "atm", "rn", "cya", "ttyl", "gtg", "dm", "dms", "pr", "prs",
        "yeah", "yea", "yep", "yup", "nope", "nah", "meh", "hmm", "oof", "yay", "tho", "thru", "cuz", "cos",
        "gonna", "wanna", "gotta", "kinda", "sorta", "dunno", "lemme", "gimme", "prolly", "probs", "obv", "def",
        "tmrw", "ppl", "msg", "msgs", "sec", "mins", "hrs", "grats", "congrats",
    ]

    // MARK: Typography

    private static func isAlphanumeric(_ c: unichar?) -> Bool {
        guard let c, let scalar = Unicode.Scalar(c) else { return false }
        return CharacterSet.letters.contains(scalar) || CharacterSet.decimalDigits.contains(scalar)
    }

    /// Typography for the token a boundary ends (from the last space, tab or newline to the
    /// boundary character itself): curly quotes, en and em dashes between words, ellipses. Prose
    /// only; `skip` is a range another fix already rewrites.
    private static func typography(at boundary: Int, ns: NSString, document: MarkdownDocument, skip: NSRange?, on: (TextMechanicsCheck) -> Bool) -> [TextMechanicsEdit] {
        guard on(.curlyQuotes) || on(.dashes) || on(.ellipses) else { return [] }
        let isSpace = { (c: unichar) in c == 0x20 || c == 0x09 || c == newline }
        var tokenStart = boundary
        while tokenStart > 0, !isSpace(ns.character(at: tokenStart - 1)) { tokenStart -= 1 }
        let end = isSpace(ns.character(at: boundary)) ? boundary : boundary + 1
        guard end > tokenStart else { return [] }
        let token = ns.substring(with: NSRange(location: tokenStart, length: end - tokenStart))
        if token.rangeOfCharacter(from: CharacterSet(charactersIn: "/@#\\:_<>")) != nil || insideUnclosedSpan(before: tokenStart, ns: ns) { return [] }
        let char = { (i: Int) -> unichar? in i >= 0 && i < ns.length ? ns.character(at: i) : nil }
        let prose = { (i: Int) -> Bool in
            if let skip, NSLocationInRange(i, skip) { return false }
            return isProseNode(at: i, document: document)
        }
        var out: [TextMechanicsEdit] = []
        var i = tokenStart
        while i < end {
            let c = ns.character(at: i)
            if on(.ellipses), c == 0x2E, i + 3 <= end, char(i + 1) == 0x2E, char(i + 2) == 0x2E, char(i + 3) != 0x2E, char(i - 1) != 0x2E, prose(i) {
                out.append(TextMechanicsEdit(range: NSRange(location: i, length: 3), replacement: "…", checks: [.ellipses]))
                i += 3
                continue
            }
            if on(.dashes), c == 0x2D, char(i + 1) == 0x2D, char(i - 1) != 0x2D, prose(i) {
                let run = char(i + 2) == 0x2D ? 3 : 2
                if char(i + run) == 0x2D {
                    i += run + 1
                    continue
                }
                let before = char(i - 1)
                let after = char(i + run)
                let between = isAlphanumeric(before) && isAlphanumeric(after)
                let alone = (i == tokenStart || before == 0x20) && (i + run == end || after == 0x20 || after == newline || after == nil)
                if between || alone {
                    out.append(TextMechanicsEdit(range: NSRange(location: i, length: run), replacement: run == 3 || between ? "—" : "–", checks: [.dashes]))
                }
                i += run
                continue
            }
            if on(.curlyQuotes), c == 0x22 || c == 0x27, prose(i) {
                let before = char(i - 1)
                let opening = i == tokenStart || before.map { [0x28, 0x5B, 0x7B, 0x2014, 0x2013, 0x2D].contains($0) } ?? false
                let replacement = c == 0x22 ? (opening ? "“" : "”") : (opening && !isAlphanumeric(before) ? "‘" : "’")
                out.append(TextMechanicsEdit(range: NSRange(location: i, length: 1), replacement: replacement, checks: [.curlyQuotes]))
            }
            i += 1
        }
        return out
    }

    /// What the checks look at for the boundary at `boundary`: the word before it, or the line it
    /// ends when it's a newline. Nil when that isn't prose, so there's nothing to show as checked.
    public static func checkedRange(at boundary: Int, in text: String, document: MarkdownDocument) -> NSRange? {
        let ns = text as NSString
        guard boundary > 0, boundary < ns.length else { return nil }
        let typed = ns.character(at: boundary)
        if typed == newline {
            var lineStart = boundary
            while lineStart > 0, ns.character(at: lineStart - 1) != newline { lineStart -= 1 }
            let line = NSRange(location: lineStart, length: boundary - lineStart)
            guard line.length > 0, !ns.substring(with: line).trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
            var last = boundary - 1
            while last > lineStart, ns.character(at: last) == 0x20 { last -= 1 }
            return isProse(NSRange(location: last, length: 1), ns: ns, document: document) ? line : nil
        }
        guard isBoundary(typed) else { return nil }
        let end = wordEnd(at: boundary, ns: ns)
        var start = end
        while start > 0, isWordCharacter(ns.character(at: start - 1)) { start -= 1 }
        let word = NSRange(location: start, length: end - start)
        guard word.length > 0, isProse(word, ns: ns, document: document), !insideUnclosedSpan(before: start, ns: ns) else { return nil }
        return word
    }

    // MARK: A whole text

    /// Every fix the checks would make in `text`, as if it had been typed: each word boundary in
    /// order, on the text the earlier fixes left, and each line end as a finished line. Fixes to
    /// the same word merge (`its` → `It's`). Ranges are in `text` as it is, and never overlap.
    /// `parse` reads a text (default: `MarkdownDocument.parse` with Swash's options).
    public static func findings(in text: String, options: TextMechanicsOptions = TextMechanicsOptions(),
                                parse: (String) -> MarkdownDocument = { MarkdownDocument.parse($0) }) -> [TextMechanicsEdit] {
        struct Applied {
            var range: NSRange
            var at: Int
            var end: Int
            var replacement: String
            var checks: [TextMechanicsCheck]
        }
        var applied: [Applied] = []
        var current = text as NSString
        var document = parse(text)
        var i = 0
        while i < current.length {
            let c = current.character(at: i)
            guard isBoundary(c) || c == newline else { i += 1; continue }
            var boundaryOptions = options
            boundaryOptions.enterEndedLine = c == newline ? true : nil
            let edits = edits(at: i, in: current as String, document: document, options: boundaryOptions)
                .sorted { $0.range.location > $1.range.location }
            var shiftHere = 0
            for edit in edits {
                let length = (edit.replacement as NSString).length
                let delta = length - edit.range.length
                let from = edit.range.location
                let to = NSMaxRange(edit.range)
                if let index = applied.firstIndex(where: { $0.at <= from && to <= $0.end && (from != to || ($0.at < from && from < $0.end)) }) {
                    var inside = applied[index]
                    let replacement = inside.replacement as NSString
                    inside.replacement = replacement.replacingCharacters(in: NSRange(location: from - inside.at, length: to - from), with: edit.replacement)
                    for check in edit.checks where !inside.checks.contains(check) { inside.checks.append(check) }
                    inside.end += delta
                    applied[index] = inside
                    for k in applied.indices where k != index && applied[k].at >= to {
                        applied[k].at += delta
                        applied[k].end += delta
                    }
                } else if applied.contains(where: { from == to ? $0.at == from && $0.end == from : $0.at < to && from < $0.end }) {
                    continue
                } else {
                    let before = applied.filter { $0.end <= from }.reduce(0) { $0 + ($1.replacement as NSString).length - $1.range.length }
                    for k in applied.indices where applied[k].at >= to {
                        applied[k].at += delta
                        applied[k].end += delta
                    }
                    applied.append(Applied(range: NSRange(location: from - before, length: to - from), at: from, end: from + length,
                                           replacement: edit.replacement, checks: edit.checks))
                }
                current = current.replacingCharacters(in: edit.range, with: edit.replacement) as NSString
                if from <= i { shiftHere += delta }
            }
            if !edits.isEmpty { document = parse(current as String) }
            i += shiftHere + 1
        }
        let original = text as NSString
        return applied
            .filter { $0.replacement != original.substring(with: $0.range) }
            .sorted { $0.range.location < $1.range.location }
            .map { TextMechanicsEdit(range: $0.range, replacement: $0.replacement, checks: $0.checks) }
    }

    /// Applies non-overlapping edits to `text`.
    public static func apply(_ edits: [TextMechanicsEdit], to text: String) -> String {
        var out = text as NSString
        for edit in edits.sorted(by: { $0.range.location > $1.range.location }) {
            out = out.replacingCharacters(in: edit.range, with: edit.replacement) as NSString
        }
        return out as String
    }

    // MARK: Words

    private static let newline: unichar = 0x0A

    /// Characters that end a word: space, tab and sentence punctuation.
    public static func isBoundary(_ c: unichar) -> Bool {
        switch c {
        case 0x20, 0x09, 0x2C, 0x2E, 0x3F, 0x21, 0x3B, 0x3A: return true // space tab , . ? ! ; :
        default: return false
        }
    }

    /// Letters and apostrophes (`'` and `’`).
    public static func isWordCharacter(_ c: unichar) -> Bool {
        if c == 0x27 || c == 0x2019 { return true }
        guard let scalar = Unicode.Scalar(c) else { return false }
        return CharacterSet.letters.contains(scalar)
    }

    /// `. ? ! ; : ,` or a line break: what can end the clause a word closes.
    private static func isClauseStop(_ c: unichar) -> Bool {
        c == 0x2E || c == 0x3F || c == 0x21 || c == 0x3B || c == 0x3A || c == 0x2C || c == newline
    }

    /// Closing quotes and brackets that can sit between a clause's last word and its stop.
    private static func isClosingMark(_ c: unichar) -> Bool {
        c == 0x22 || c == 0x201D || c == 0x29 || c == 0x5D || c == 0x00BB
    }

    /// The word before one or two closing quotes or brackets that end at `boundary` (`found` in
    /// `How its found".`), with a trailing straight or curly closing single quote left off
    /// (`found'`, since `'` and `’` are word characters). Nil when there is nothing to peel.
    private static func wordBeforeClosingMarks(at boundary: Int, ns: NSString) -> (range: NSRange, text: String)? {
        var end = boundary
        var peeled = 0
        while end > 0, peeled < 2, isClosingMark(ns.character(at: end - 1)) {
            end -= 1
            peeled += 1
        }
        while end > 1, ns.character(at: end - 1) == 0x27 || ns.character(at: end - 1) == 0x2019,
              isWordCharacter(ns.character(at: end - 2)) {
            end -= 1
            peeled += 1
        }
        var start = end
        while start > 0, isWordCharacter(ns.character(at: start - 1)) { start -= 1 }
        guard peeled > 0, end > start else { return nil }
        let range = NSRange(location: start, length: end - start)
        return (range, ns.substring(with: range))
    }

    /// Missing apostrophes. Words that are also real words without one (its, well, were, ill, id,
    /// wont, lets, shell, hell, wed) aren't here.
    public static let contractions: [String: String] = [
        "dont": "don't", "doesnt": "doesn't", "didnt": "didn't", "cant": "can't", "couldnt": "couldn't",
        "shouldnt": "shouldn't", "wouldnt": "wouldn't", "isnt": "isn't", "arent": "aren't", "wasnt": "wasn't",
        "werent": "weren't", "havent": "haven't", "hasnt": "hasn't", "hadnt": "hadn't", "mustnt": "mustn't",
        "neednt": "needn't", "youre": "you're", "theyre": "they're", "youve": "you've", "theyve": "they've",
        "weve": "we've", "youll": "you'll", "theyll": "they'll", "youd": "you'd", "theyd": "they'd",
        "thats": "that's", "whats": "what's", "theres": "there's", "heres": "here's", "wheres": "where's",
        "whos": "who's", "hes": "he's", "shes": "she's", "aint": "ain't", "im": "I'm", "ive": "I've",
    ]

    private static let pronounForms: [String: String] = ["i": "I", "i'm": "I'm", "i've": "I've", "i'd": "I'd", "i'll": "I'll",
                                                         "i’m": "I’m", "i’ve": "I’ve", "i’d": "I’d", "i’ll": "I’ll"]

    /// Words always written in capitals. Only lowercase spellings are changed (`Ok` might be a name).
    public static let capitalWords: [String: String] = ["ok": "OK"]

    private static func fixedWord(_ word: String, chat: Bool, on: (TextMechanicsCheck) -> Bool) -> (word: String, check: TextMechanicsCheck)? {
        if on(.pronounI), let fixed = pronounForms[word] { return (fixed, .pronounI) }
        if !chat, on(.capitals), let fixed = capitalWords[word] { return (fixed, .capitals) }
        guard on(.contractions) else { return nil }
        let lower = word.lowercased()
        guard let fixed = contractions[lower] else { return nil }
        if lower == "im" || lower == "ive" { return word == "IM" || word == "IVE" ? nil : (fixed, .contractions) }
        if word == lower { return (fixed, .contractions) }
        if word == word.uppercased() { return (fixed.uppercased(), .contractions) }
        if word == word.prefix(1).uppercased() + word.dropFirst() { return (fixed.prefix(1).uppercased() + fixed.dropFirst(), .contractions) }
        return nil // mixed case: a name or a code word
    }

    /// The word before the one at `start` when a single space separates them, and the line up to the end of `word`.
    private static func previousWord(before start: Int, word: String, ns: NSString) -> (range: NSRange, text: String, line: String, offsetInLine: Int)? {
        guard start >= 2, ns.character(at: start - 1) == 0x20 else { return nil }
        var previousStart = start - 1
        while previousStart > 0, isWordCharacter(ns.character(at: previousStart - 1)) { previousStart -= 1 }
        let range = NSRange(location: previousStart, length: start - 1 - previousStart)
        guard range.length > 0 else { return nil }
        var lineStart = previousStart
        while lineStart > 0, ns.character(at: lineStart - 1) != newline { lineStart -= 1 }
        let line = ns.substring(with: NSRange(location: lineStart, length: start + (word as NSString).length - lineStart))
        return (range, ns.substring(with: range), line, previousStart - lineStart)
    }

    private static func tag(at offset: Int, in line: String, tagger: TextMechanicsTagger) -> TextMechanicsWordClass? {
        tagger(line).first { $0.range.location <= offset && offset < NSMaxRange($0.range) }?.tag
    }

    private static let itsBlockingPrevious: Set<String> = ["in", "of", "with", "for", "from", "by", "at", "on", "into", "has", "have", "had"]
    private static let itsPredicateWords: Set<String> = ["ok", "okay", "much", "too", "very", "quite", "enough"]
    private static let itsPredicateFollowers: Set<TextMechanicsWordClass> = [.preposition, .conjunction, .pronoun, .determiner, .verb, .adverb]
    private static let clauseConnectors: Set<String> = [
        "and", "but", "or", "yet", "if", "when", "while", "once", "since", "because", "though", "although",
        "unless", "until", "where", "whether", "that", "then", "now", "think", "know", "hope", "guess", "bet",
        "say", "said", "sure"
    ]
    private static let illCollocations: Set<String> = [
        "will", "health", "effect", "effects", "intent", "intentions", "temper", "humor", "humour",
        "fortune", "luck", "fate", "repute", "fame", "wind", "omen", "feeling", "feelings", "treatment",
        "use", "ease", "at", "equipped", "advised", "suited", "conceived", "fated", "informed",
        "prepared", "timed", "defined", "gotten", "bred", "mannered", "natured", "starred"
    ]
    private static let bareInfinitiveEdExceptions: Set<String> = ["need", "feed", "seed", "heed", "bleed", "breed", "speed", "shed", "shred", "tread", "spread", "embed"]
    private static let bareInfinitiveIngExceptions: Set<String> = ["bring", "sing", "ring", "swing", "cling", "fling", "sting", "string", "wring", "ping"]
    private static let idFollowingWords: Set<String> = ["like", "rather", "still", "just", "prefer", "love", "hate", "want", "need", "hope", "wish"]
    private static let idExcludedFollowers: Set<String> = ["is", "was", "are", "were", "has", "does", "goes"]

    private static func itsReplacement(_ text: String) -> String? {
        switch text {
        case "its": return "it's"
        case "ITS": return "IT'S"
        case "Its": return "It's"
        default: return nil
        }
    }

    private static func isBlockedBeforeIts(ns: NSString, itsRange: NSRange, itsText: String) -> Bool {
        guard let before = previousWord(before: itsRange.location, word: itsText, ns: ns) else { return false }
        return itsBlockingPrevious.contains(before.text.lowercased())
    }

    /// `its` before an adverb, determiner, non-3sg verb, pronoun, predicate word or confirmed predicative adjective is "it's".
    private static func itsBefore(word: String, at start: Int, typed: unichar, ns: NSString, document: MarkdownDocument, tagger: TextMechanicsTagger) -> TextMechanicsEdit? {
        let wordLower = word.lowercased()
        let previous = previousWord(before: start, word: word, ns: ns)
        if let previous, previous.range.length == 3, previous.text.lowercased() == "its",
           isProse(previous.range, ns: ns, document: document) {
            if !isBlockedBeforeIts(ns: ns, itsRange: previous.range, itsText: previous.text) {
                let lineStart = previous.range.location - previous.offsetInLine
                let tag = tag(at: start - lineStart, in: previous.line, tagger: tagger)
                // A past participle waits for the next word: `its found objects` is possessive,
                // `How its found.` and `its found in the attic` aren't. `its been` never is.
                if wordLower != "been", isParticipleForIts(word, tag: tag) {
                    guard isClauseStop(typed), startsClauseForIts(previous.range.location, ns: ns, document: document),
                          let fixed = itsReplacement(previous.text) else { return nil }
                    return TextMechanicsEdit(range: previous.range, replacement: fixed, checks: [.contractions])
                }
                let isVerb = tag == .verb && !(wordLower.hasSuffix("s") && !wordLower.hasSuffix("ss"))
                let isImmediate =
                    (tag != nil && (tag == .adverb || tag == .determiner || tag == .pronoun || isVerb)) ||
                    itsPredicateWords.contains(wordLower) ||
                    wordLower == "been" ||
                    (typed == newline && tag == .adjective && wordLower != "own")
                if isImmediate, let fixed = itsReplacement(previous.text) {
                    return TextMechanicsEdit(range: previous.range, replacement: fixed, checks: [.contractions])
                }
            }
            return nil
        }
        guard let adj = previous, adj.text.lowercased() != "own",
              let itsWord = previousWord(before: adj.range.location, word: adj.text, ns: ns),
              itsWord.range.length == 3, itsWord.text.lowercased() == "its",
              isProse(itsWord.range, ns: ns, document: document),
              !isBlockedBeforeIts(ns: ns, itsRange: itsWord.range, itsText: itsWord.text) else { return nil }
        let adjTag = tag(at: adj.offsetInLine, in: adj.line, tagger: tagger)
        // `its <participle> <by|in|now|…>`: `its done by hand`, `its gone now`
        if participleFollowersForIts.contains(wordLower), adj.text.lowercased() != "been",
           isParticipleForIts(adj.text, tag: adjTag), startsClauseForIts(itsWord.range.location, ns: ns, document: document),
           let fixed = itsReplacement(itsWord.text) {
            return TextMechanicsEdit(range: itsWord.range, replacement: fixed, checks: [.contractions])
        }
        guard adjTag == .adjective else { return nil }
        let lineStart = adj.range.location - adj.offsetInLine
        let wordTag = tag(at: start - lineStart, in: adj.line, tagger: tagger)
        let confirmsPredicative =
            (wordTag != nil && itsPredicateFollowers.contains(wordTag!)) ||
            wordLower == "to" ||
            word.contains("'") ||
            word.contains("’") ||
            contractions[wordLower] != nil ||
            pronounForms[wordLower] != nil
        guard confirmsPredicative, let fixed = itsReplacement(itsWord.text) else { return nil }
        return TextMechanicsEdit(range: itsWord.range, replacement: fixed, checks: [.contractions])
    }

    /// Past participles that never follow a possessive `its` on their own (`its found`, `its gone`).
    private static let irregularParticiplesForIts: Set<String> = [
        "been", "done", "gone", "found", "seen", "known", "shown", "given", "taken", "written",
        "broken", "chosen", "made", "built", "sent", "kept", "held", "paid", "sold", "bought",
        "brought", "caught", "taught", "meant", "become", "begun", "driven", "eaten", "fallen",
        "forgotten", "frozen", "hidden", "spoken", "stolen", "thrown", "worn", "grown", "drawn",
        "flown", "blown", "torn", "proven", "shaken", "beaten", "gotten", "got",
    ]

    /// `-ed` and `-en` words that are nouns, adjectives or base-form verbs, never the participle
    /// after `it's`: `its speed.`, `its garden.`, `its own.`
    private static let nonParticipleEdEnWords: Set<String> = [
        "need", "seed", "speed", "feed", "breed", "greed", "creed", "weed", "bleed", "red", "bed",
        "shed", "hundred", "sacred", "naked", "wicked", "kindred", "hatred", "rugged", "ragged",
        "crooked", "beloved", "aged", "wretched", "own", "even", "seven", "often", "open", "oven",
        "garden", "kitchen", "children", "golden", "wooden", "token", "screen", "green", "queen",
        "between", "citizen", "linen", "heaven", "omen", "women", "men", "ten", "then", "when",
        "listen", "happen", "chicken", "warden", "burden", "pollen", "siren", "kitten", "mitten",
        "eleven", "fifteen", "sixteen", "teen", "keen",
    ]

    /// Closed-class words that follow a participle in a clause but never a modifier: `its done by
    /// hand`, `its found in the attic`, `its gone now`. Not `and` (`its painted and tiled walls`).
    private static let participleFollowersForIts: Set<String> = [
        "by", "in", "on", "at", "to", "for", "with", "from", "into", "onto", "through", "under",
        "over", "now", "already", "here", "there", "again", "yet", "too", "well", "before", "after",
        "since", "until", "so", "as", "because", "if", "when", "while", "anyway", "online", "away",
        "out", "up", "down", "off", "back", "early", "late", "later", "today", "yesterday",
    ]

    /// Whether `word` reads as a past participle after `it's`: an irregular one, or a lowercase
    /// regular `-ed`/`-en` form the tagger read as a verb. With no tags (the iOS Simulator), only
    /// the irregular ones.
    private static func isParticipleForIts(_ word: String, tag: TextMechanicsWordClass?) -> Bool {
        let lower = word.lowercased()
        if irregularParticiplesForIts.contains(lower) { return true }
        guard word == lower, !nonParticipleEdEnWords.contains(lower), (lower as NSString).length >= 5,
              lower.hasSuffix("ed") ? !lower.hasSuffix("eed") : lower.hasSuffix("en") && !lower.hasSuffix("een") else { return false }
        return tag == .verb
    }

    /// Words after which `its` can open a clause (`How its found`, `I think its done`).
    private static let clauseStartersForIts: Set<String> = [
        "if", "when", "whenever", "where", "wherever", "while", "because", "since", "though",
        "although", "unless", "until", "once", "that", "whether", "and", "but", "or", "so",
        "yet", "as", "than", "how", "why", "after", "before",
        "think", "thinks", "thought", "know", "knows", "knew", "believe", "believes", "believed",
        "feel", "feels", "felt", "hope", "hopes", "hoped", "say", "says", "said",
        "see", "sees", "saw", "find", "finds", "found", "mean", "means", "meant",
        "guess", "guesses", "guessed", "suppose", "supposes", "supposed",
        "sure", "glad", "afraid", "happy", "sorry", "certain", "clear", "obvious", "true",
        "maybe", "perhaps", "yes", "no", "well", "now", "then", "also", "still", "actually",
        "probably", "possibly", "certainly", "definitely", "surely", "really",
    ]

    /// Whether `its` at `location` opens a clause, where `it's` fits: at a sentence start, after
    /// a comma, dash or opening quote or bracket, or after a word that opens one. Not after a
    /// verb that takes an object (`I like its painted`) or a preposition (`with its hidden`).
    private static func startsClauseForIts(_ location: Int, ns: NSString, document: MarkdownDocument) -> Bool {
        if startsSentence(at: location, ns: ns, document: document) { return true }
        var i = location
        while i > 0, ns.character(at: i - 1) == 0x20 || ns.character(at: i - 1) == 0x09 { i -= 1 }
        guard i > 0 else { return true }
        let c = ns.character(at: i - 1)
        if [0x2C, 0x3B, 0x3A, 0x2014, 0x2013, 0x28, 0x5B, 0x22, 0x201C, 0x2018].contains(c) || c == newline { return true }
        var wordStart = i
        while wordStart > 0, isWordCharacter(ns.character(at: wordStart - 1)) { wordStart -= 1 }
        guard wordStart < i else { return false }
        return clauseStartersForIts.contains(ns.substring(with: NSRange(location: wordStart, length: i - wordStart)).lowercased())
    }

    private static func isSubjectPosition(at from: Int, ns: NSString, document: MarkdownDocument) -> Bool {
        if startsSentence(at: from, ns: ns, document: document) { return true }
        var i = from
        while i > 0, ns.character(at: i - 1) == 0x20 || ns.character(at: i - 1) == 0x09 { i -= 1 }
        if i > 0 {
            let c = ns.character(at: i - 1)
            if c == 0x2C || c == 0x3B || c == 0x2014 || c == 0x2013 { return true }
        }
        if from >= 2, ns.character(at: from - 1) == 0x20 {
            var wordStart = from - 1
            while wordStart > 0, isWordCharacter(ns.character(at: wordStart - 1)) { wordStart -= 1 }
            if wordStart < from - 1 {
                let prev = ns.substring(with: NSRange(location: wordStart, length: from - 1 - wordStart)).lowercased()
                if clauseConnectors.contains(prev) { return true }
            }
        }
        return false
    }

    private static func isBareInfinitive(_ wordLower: String, wordTag: TextMechanicsWordClass?, probeTag: TextMechanicsWordClass?) -> Bool {
        if wordLower.hasSuffix("s"), !wordLower.hasSuffix("ss") { return false }
        if wordLower.hasSuffix("ed"), !bareInfinitiveEdExceptions.contains(wordLower) { return false }
        if wordLower.hasSuffix("ing"), !bareInfinitiveIngExceptions.contains(wordLower) { return false }
        return wordTag == .verb || probeTag == .verb
    }

    /// `id` and `ill` in subject position before a compatible verb/adverb become `I'd` and `I'll`.
    private static func pronounContractionBefore(word: String, at start: Int, ns: NSString, document: MarkdownDocument, tagger: TextMechanicsTagger) -> TextMechanicsEdit? {
        guard let previous = previousWord(before: start, word: word, ns: ns) else { return nil }
        let forms = ["id": "I'd", "Id": "I'd", "ill": "I'll", "Ill": "I'll"]
        guard let fixed = forms[previous.text], isProse(previous.range, ns: ns, document: document),
              isSubjectPosition(at: previous.range.location, ns: ns, document: document) else { return nil }
        let wordLower = word.lowercased()
        let prevLower = previous.text.lowercased()
        let lineStart = previous.range.location - previous.offsetInLine
        let wordTag = tag(at: start - lineStart, in: previous.line, tagger: tagger)
        if prevLower == "ill" {
            guard !illCollocations.contains(wordLower) else { return nil }
            let probeTag = tag(at: 7, in: "I will \(word)", tagger: tagger)
            guard isBareInfinitive(wordLower, wordTag: wordTag, probeTag: probeTag) else { return nil }
        } else {
            guard !idExcludedFollowers.contains(wordLower) else { return nil }
            let prevTag = tag(at: previous.offsetInLine, in: previous.line, tagger: tagger)
            let probeTag = tag(at: 8, in: "I would \(word)", tagger: tagger)
            let validFollower =
                idFollowingWords.contains(wordLower) ||
                wordTag == .verb ||
                wordTag == .adverb ||
                probeTag == .verb ||
                probeTag == .adverb ||
                prevTag == .pronoun ||
                prevTag == .verb
            guard validFollower else { return nil }
        }
        return TextMechanicsEdit(range: previous.range, replacement: fixed, checks: [.contractions])
    }

    private static let clauseConjunctionChecks: [String: TextMechanicsCheck] = [
        "and": .clauseCommaAnd,
        "or": .clauseCommaOr,
        "so": .clauseCommaSo,
        "yet": .clauseCommaYet,
        "for": .clauseCommaFor
    ]
    private static let coordinatingConjunctions: Set<String> = ["and", "or", "but", "so", "yet", "for"]
    private static let objectPronouns: Set<String> = ["me", "him", "her", "us", "them", "whom"]
    private static let relativePronouns: Set<String> = ["that", "which", "who", "whom", "whose"]
    private static let subjectContractions: Set<String> = [
        "i'm", "i've", "i'd", "i'll", "it's", "it'd", "it'll", "we're", "we've", "we'd", "we'll",
        "you're", "you've", "you'd", "you'll", "they're", "they've", "they'd", "they'll",
        "he's", "he'd", "he'll", "she's", "she'd", "she'll", "that's", "there's", "here's"
    ]
    private static let soExcludedBefore: Set<String> = ["and", "or", "but", "so", "yet", "for", "even", "just", "more", "less", "all", "ever"]
    private static let soExcludedAfter: Set<String> = ["that", "much", "many", "few", "little", "such"]
    /// A modal after "so" usually means "so that" ("I left early so I could catch the train"): no comma.
    private static let soPurposeModals: Set<String> = [
        "could", "would", "can", "will", "might", "may", "should", "shall",
        "couldn't", "wouldn't", "can't", "cannot", "won't", "shouldn't", "mightn't"
    ]
    /// Words after a participle that make it modify the noun before it ("the families affected by
    /// the fire", "the forms provided online"), not the verb of a new clause.
    private static let participleModifierFollowers: Set<String> = [
        "by", "in", "on", "to", "at", "for", "with", "from", "into", "onto", "under", "over", "through",
        "during", "via", "inside", "outside", "online", "offline", "here", "there", "below", "above",
        "earlier", "later", "yesterday", "today", "elsewhere", "abroad", "overseas"
    ]
    private static let yetExcludedBefore: Set<String> = ["and", "or", "but", "so", "yet", "for", "not", "as", "just"]
    private static let forExcludedBefore: Set<String> = [
        "and", "or", "but", "so", "yet", "for",
        "wait", "waited", "waiting", "look", "looked", "looking", "ask", "asked", "asking",
        "hope", "hoped", "hoping", "pay", "paid", "paying", "search", "searched", "searching",
        "care", "cared", "caring", "thank", "thanked", "thanking", "apologize", "apologized",
        "sorry", "ready", "good", "bad", "hard", "easy", "late", "early", "time", "reason", "need", "plan", "room", "space"
    ]

    private static func isClauseBreak(_ c: unichar) -> Bool {
        c == newline || c == 0x2E || c == 0x3F || c == 0x21 || c == 0x3B || c == 0x3A || c == 0x2C
    }

    private static func commaBeforeConjunction(
        word: String,
        at start: Int,
        ns: NSString,
        document: MarkdownDocument,
        tagger: TextMechanicsTagger,
        on: (TextMechanicsCheck) -> Bool
    ) -> TextMechanicsEdit? {
        let end = start + (word as NSString).length
        var pos = start
        var conj: (range: NSRange, text: String, lower: String)?
        while pos > 0 {
            while pos > 0, ns.character(at: pos - 1) == 0x20 || ns.character(at: pos - 1) == 0x09 { pos -= 1 }
            if pos == 0 || isClauseBreak(ns.character(at: pos - 1)) { break }
            var wStart = pos
            while wStart > 0, isWordCharacter(ns.character(at: wStart - 1)) { wStart -= 1 }
            if wStart == pos { break }
            let wRange = NSRange(location: wStart, length: pos - wStart)
            let wText = ns.substring(with: wRange)
            let wLower = wText.lowercased()
            if wLower == "but" { break }
            if clauseConjunctionChecks[wLower] != nil {
                if pos < start, ns.character(at: pos) == 0x20 {
                    conj = (wRange, wText, wLower)
                }
                break
            }
            pos = wStart
        }
        guard let conj, isProse(conj.range, ns: ns, document: document),
              let checkId = clauseConjunctionChecks[conj.lower], on(checkId),
              let before = previousWord(before: conj.range.location, word: conj.text, ns: ns) else { return nil }
        let beforeLower = before.text.lowercased()
        if conj.lower == "so", soExcludedBefore.contains(beforeLower) { return nil }
        if conj.lower == "yet", yetExcludedBefore.contains(beforeLower) { return nil }
        if conj.lower == "for", forExcludedBefore.contains(beforeLower) { return nil }
        if (conj.lower == "and" || conj.lower == "or"), coordinatingConjunctions.contains(beforeLower) { return nil }

        var clauseStart = before.range.location
        while clauseStart > 0, !isClauseBreak(ns.character(at: clauseStart - 1)) { clauseStart -= 1 }
        // Tag the whole line once: a tagger reads a clause on its own worse ("I sent" alone is a
        // determiner and a number to NLTagger), so each clause takes its words from the line's tags.
        var lineStart = clauseStart
        while lineStart > 0, ns.character(at: lineStart - 1) != newline { lineStart -= 1 }
        let lineTags = tagger(ns.substring(with: NSRange(location: lineStart, length: end - lineStart)))
        func wordsIn(_ from: Int, _ to: Int) -> [(range: NSRange, tag: TextMechanicsWordClass)] {
            lineTags
                .filter { $0.range.location >= from - lineStart && NSMaxRange($0.range) <= to - lineStart }
                .map { (range: NSRange(location: $0.range.location + lineStart - from, length: $0.range.length), tag: $0.tag) }
        }
        let clause1 = wordsIn(clauseStart, NSMaxRange(before.range))
        guard clause1.count >= 2, clause1.contains(where: { $0.tag == .verb }) else { return nil }

        let clause2Start = NSMaxRange(conj.range) + 1
        guard clause2Start <= end else { return nil }
        let clause2Text = ns.substring(with: NSRange(location: clause2Start, length: end - clause2Start))
        let clause2Ns = clause2Text as NSString
        let clause2 = wordsIn(clause2Start, end)
        guard clause2.count >= 2 else { return nil }
        let firstText = clause2Ns.substring(with: clause2[0].range).lowercased().replacingOccurrences(of: "’", with: "'")
        let isSubjectContraction = subjectContractions.contains(firstText)
        let startsWithSubject =
            (clause2[0].tag == .pronoun && !objectPronouns.contains(firstText)) ||
            clause2[0].tag == .determiner ||
            isSubjectContraction
        guard startsWithSubject else { return nil }
        if conj.lower == "so", soExcludedAfter.contains(firstText) { return nil }

        var firstVerbIndex = clause2.firstIndex { $0.tag == .verb }
        let contractedVerbOnly = firstVerbIndex == nil && isSubjectContraction
        if contractedVerbOnly { firstVerbIndex = 0 }
        guard let verbIndex = firstVerbIndex else { return nil }

        if verbIndex > 0 {
            // "to quickly get started": an infinitive, not a new clause's verb (the adverbs in between are stepped over)
            var j = verbIndex - 1
            while j > 0, isAdverbToken(clause2Ns.substring(with: clause2[j].range), tag: clause2[j].tag) { j -= 1 }
            if clause2Ns.substring(with: clause2[j].range).lowercased() == "to" { return nil }
            for i in 1..<verbIndex {
                let midText = clause2Ns.substring(with: clause2[i].range).lowercased()
                if relativePronouns.contains(midText) { return nil }
                // "the article you sent": a pronoun after a noun phrase starts a reduced relative clause, not a new subject
                if clause2[0].tag == .determiner, clause2[i].tag == .pronoun { return nil }
                if conj.lower == "for", clause2[0].tag == .determiner, clause2[i].tag == .preposition { return nil }
            }
        }

        if conj.lower == "so" {
            // "so I could leave": "so that", a purpose clause, not a result
            for i in 0...verbIndex {
                let token = clause2Ns.substring(with: clause2[i].range).lowercased().replacingOccurrences(of: "’", with: "'")
                if soPurposeModals.contains(token) || token.hasSuffix("'d") || token.hasSuffix("'ll") { return nil }
            }
        }

        var isVerbCompletion = contractedVerbOnly ? clause2.count == 2 : verbIndex == clause2.count - 1
        // "the families affected by the fire": a participle straight after a determiner and noun may
        // modify the noun, so it only counts as the clause's verb once the next word shows it isn't
        // followed by a preposition or adverb ("the team missed the train").
        let verbText = clause2Ns.substring(with: clause2[verbIndex].range).lowercased()
        if !contractedVerbOnly, clause2[0].tag == .determiner, verbIndex >= 2, looksLikePastParticiple(verbText) {
            if verbIndex + 1 < clause2.count {
                let next = clause2[verbIndex + 1]
                let nextText = clause2Ns.substring(with: next.range).lowercased()
                if participleModifierFollowers.contains(nextText) || [.preposition, .adverb, .conjunction].contains(next.tag) { return nil }
                isVerbCompletion = verbIndex == clause2.count - 2
            } else {
                isVerbCompletion = false
            }
        }
        if conj.lower == "and" || conj.lower == "or" {
            if clause1.count < 5 && clause2.count < 5 { return nil }
            let shouldFire = clause1.count >= 5 ? isVerbCompletion : clause2.count == 5
            guard shouldFire else { return nil }
        } else if !isVerbCompletion {
            return nil
        }

        return TextMechanicsEdit(range: NSRange(location: NSMaxRange(before.range), length: 0), replacement: ",", checks: [checkId])
    }

    private static func isAdverbToken(_ text: String, tag: TextMechanicsWordClass) -> Bool {
        tag == .adverb || ((text as NSString).length > 3 && text.lowercased().hasSuffix("ly"))
    }

    /// Words before "but" that make it mean "except" ("nothing but the truth"): no comma.
    private static let exceptBefore: Set<String> = ["nothing", "anything", "everything", "all", "none", "nobody", "anyone",
                                                     "everyone", "no", "any", "every", "last", "next", "not", "only"]

    /// "but" starts a new clause when the word after it begins one (a pronoun, determiner,
    /// preposition or adverb) and the clause before it has a verb and at least two words.
    private static func commaBeforeBut(word: String, at start: Int, ns: NSString, document: MarkdownDocument, tagger: TextMechanicsTagger) -> TextMechanicsEdit? {
        guard let but = previousWord(before: start, word: word, ns: ns), but.text.lowercased() == "but",
              word.lowercased() != "also", isProse(but.range, ns: ns, document: document),
              let before = previousWord(before: but.range.location, word: but.text, ns: ns),
              !exceptBefore.contains(before.text.lowercased()) else { return nil }
        var clauseStart = before.range.location
        while clauseStart > 0 {
            let c = ns.character(at: clauseStart - 1)
            if c == newline || c == 0x2E || c == 0x3F || c == 0x21 || c == 0x3B || c == 0x3A || c == 0x2C { break }
            clauseStart -= 1
        }
        let clause = tagger(ns.substring(with: NSRange(location: clauseStart, length: NSMaxRange(before.range) - clauseStart)))
        guard clause.count >= 2, clause.contains(where: { $0.tag == .verb }),
              let tag = tag(at: but.offsetInLine + but.range.length + 1, in: but.line, tagger: tagger),
              [.pronoun, .determiner, .preposition, .adverb].contains(tag) else { return nil }
        return TextMechanicsEdit(range: NSRange(location: NSMaxRange(before.range), length: 0), replacement: ",", checks: [.clauseComma])
    }

    private static let openingSubjectFollowers: Set<String> = [
        "i", "i'm", "i've", "i'll", "i'd", "im", "we", "we're", "we'll", "we'd", "we've",
        "you", "you're", "you'll", "you'd", "you've", "he", "he's", "he'll", "he'd",
        "she", "she's", "she'll", "she'd", "it", "it's", "it'll", "it'd", "its",
        "they", "they're", "they'll", "they'd", "they've", "that", "that's", "thats",
        "this", "there", "there's", "theres"
    ]
    private static let wellFollowers: Set<String> = openingSubjectFollowers.union([
        "actually", "yes", "no", "maybe", "perhaps", "probably", "obviously", "clearly",
        "frankly", "honestly", "let's", "lets", "what", "how", "why", "when", "where",
        "who", "if", "then", "so", "thanks", "thank"
    ])
    private static let noFollowers: Set<String> = openingSubjectFollowers.union([
        "thanks", "thank", "sorry", "actually", "really", "of"
    ])
    /// What may follow an opening "Yes" for a comma: "Yes votes won" opens with a noun phrase.
    private static let yesFollowers: Set<String> = openingSubjectFollowers.union([
        "thanks", "thank", "please", "sorry", "actually", "really", "of", "indeed", "absolutely",
        "definitely", "exactly", "sure", "let's", "lets", "sir", "ma'am", "madam"
    ])
    private static let ohExcludedFollowers: Set<String> = [
        "my", "dear", "god", "gosh", "boy", "lord", "hell", "man", "no"
    ]
    private static let okFollowers: Set<String> = openingSubjectFollowers.union([
        "let's", "lets", "sounds", "got", "fair", "great", "good", "cool", "fine",
        "sure", "thanks", "thank", "then", "now", "well", "here", "wait"
    ])
    private static let sureFollowers: Set<String> = openingSubjectFollowers.union([
        "let's", "lets", "no", "why", "go", "thanks", "thank"
    ])
    private static let howeverDegreeWords: Set<String> = [
        "hard", "much", "many", "long", "far", "fast", "often", "soon", "well",
        "small", "large", "big", "little", "few", "bad", "badly", "high", "low",
        "early", "late"
    ]
    private static let unambiguousConjunctiveAdverbs: Set<String> = [
        "meanwhile", "therefore", "furthermore", "moreover", "nevertheless", "nonetheless",
        "consequently", "accordingly", "additionally"
    ]
    private static let sentenceAdverbsLy: Set<String> = [
        "unfortunately", "fortunately", "obviously", "clearly", "honestly", "frankly",
        "thankfully", "hopefully", "surprisingly", "interestingly", "naturally"
    ]
    private static let openingTwoWordPhrases: [String: Set<String>] = [
        "of course": ["of", "is", "not"],
        "in fact": ["of", "is"],
        "for example": ["of", "is"],
        "for instance": [],
        "in addition": ["to"]
    ]
    private static let openingThreeWordPhrases: [String: Set<String>] = [
        "by the way": [],
        "as a result": ["of"]
    ]
    private static let greetingWords: Set<String> = ["hi", "hello", "hey"]
    private static let vocativeSingleOpeners: Set<String> = [
        "thanks", "sorry", "welcome", "bye", "goodbye", "cheers"
    ]
    private static let vocativeTwoWordOpeners: Set<String> = [
        "thank you", "good morning", "good afternoon", "good evening", "good night", "good luck"
    ]
    private static let nonNameOpeners: Set<String> = [
        "i", "may", "will", "can", "could", "would", "should", "do", "did", "does",
        "are", "is", "was", "were", "have", "has", "had", "let", "please", "mark",
        "grant", "hope", "grace", "art", "bill", "bob", "pat", "sue", "rob", "rich",
        "frank", "just", "even", "only", "still", "well", "now", "then", "here", "there",
        "yes", "no", "oh", "ah", "hi", "hey", "hello", "dear", "the", "a", "an",
        "this", "that", "these", "those", "my", "our", "your", "his", "her", "its",
        "their", "we", "you", "he", "she", "it", "they", "one", "two", "all", "some",
        "many", "most", "few", "each", "every", "both", "either", "neither", "none",
        "any", "such", "what", "which", "who", "whom", "whose", "where", "when", "why",
        "how", "if", "as", "so", "or", "but", "and", "for", "nor", "yet", "at", "by",
        "in", "of", "on", "to", "up", "with", "from", "into", "over", "under", "after",
        "before", "since", "while", "until", "unless", "because", "although", "though",
        "whether", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
        "sunday", "january", "february", "march", "april", "june", "july", "august",
        "september", "october", "november", "december"
    ]
    /// What may follow a sentence-opening name to make it direct address ("Sam, please wait").
    /// Pronouns are left out: "People we met" and "Things I like" open with a noun and a reduced
    /// relative clause, which a word tagger cannot tell from "John I think".
    /// "thanks" and "thank" are left out too: "Sam thanks you" and "Management thanks everyone" are statements.
    private static let startVocativeFollowers: Set<String> = ["please", "sorry", "hi", "hello", "hey"]
    /// Capitalised words after a greeting or closing that are not people ("Hello World", "Welcome Home").
    private static let nonAddressWords: Set<String> = ["world", "home", "back", "aboard"]
    /// Days and months: capitalised nouns that are not people ("Good luck Monday").
    private static let calendarWords: Set<String> = [
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december"
    ]

    private static func isCapitalizedName(_ word: String, tag: TextMechanicsWordClass?) -> Bool {
        guard tag == .noun, (word as NSString).length >= 2,
              let first = word.unicodeScalars.first, CharacterSet.uppercaseLetters.contains(first) else { return false }
        return word.unicodeScalars.dropFirst().contains { CharacterSet.lowercaseLetters.contains($0) }
    }

    /// A capitalised word after a greeting or closing ("Hi Sam", "Thanks John") is a name unless it is
    /// tagged as something else: taggers often leave names untagged ("Hey Alex" is `.otherWord` to NLTagger).
    private static func isAddressedName(_ word: String, tag: TextMechanicsWordClass?) -> Bool {
        (tag == nil || tag == .other || tag == .noun) && isCapitalizedName(word, tag: .noun) &&
            !calendarWords.contains(word.lowercased()) && !nonAddressWords.contains(word.lowercased())
    }

    /// A greeting or closing and a capitalised word are direct address only when the word after them
    /// carries on the sentence. A word in Title Case ("Good Luck Charms", "Hello World Tour") or a verb
    /// ("Hey Jude is a song") makes them a title or a subject, so the comma waits for that next word.
    private static func continuesAfterAddress(_ word: String, tag: TextMechanicsWordClass?) -> Bool {
        if tag == .verb { return false }
        let lower = word.lowercased().replacingOccurrences(of: "’", with: "'")
        // Taggers differ on "is" after a name ("Hey Jude is"), so auxiliaries count as verbs by name
        if addressAuxiliaries.contains(lower) { return false }
        if let first = word.unicodeScalars.first, CharacterSet.uppercaseLetters.contains(first), lower != "i", !lower.hasPrefix("i'") {
            return false
        }
        return true
    }

    /// Auxiliaries and copulas that make the capitalised word before them a subject, whatever the tagger says.
    private static let addressAuxiliaries: Set<String> = [
        "is", "are", "was", "were", "has", "have", "had", "does", "do", "did",
        "will", "would", "can", "could", "should", "shall", "may", "might", "must",
    ]

    /// The word at `location` is in a heading, where "# Hello World" is a title, not a greeting.
    private static func isInHeading(at location: Int, document: MarkdownDocument) -> Bool {
        var current: MarkdownNode? = node(at: location, in: document)
        while let n = current {
            if case .heading = n.kind { return true }
            current = n.parent
        }
        return false
    }

    private static func openingComma(word: String, at start: Int, ns: NSString, document: MarkdownDocument, tagger: TextMechanicsTagger) -> TextMechanicsEdit? {
        guard let prev = previousWord(before: start, word: word, ns: ns), isProse(prev.range, ns: ns, document: document) else { return nil }
        let prevLower = prev.text.lowercased()
        let wordLower = word.lowercased()
        let wordKey = wordLower.replacingOccurrences(of: "’", with: "'")
        let wordTag = tag(at: start - (prev.range.location - prev.offsetInLine), in: prev.line, tagger: tagger)

        if startsSentence(at: prev.range.location, ns: ns, document: document) {
            if prevLower == "yes" {
                if yesFollowers.contains(wordKey) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "no" {
                if noFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "well" {
                if wellFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "oh" {
                if !ohExcludedFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "ok" || prevLower == "okay" {
                if okFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "sure" {
                if sureFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "however" {
                // "However you look at it", "However strongly you feel": "in whatever way", no comma
                if wordTag != .adjective && wordTag != .pronoun && !howeverDegreeWords.contains(wordLower) &&
                    !openingSubjectFollowers.contains(wordKey) && !wordLower.hasSuffix("ly") {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "instead" {
                if wordLower != "of" {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if prevLower == "otherwise" {
                if wordLower != "known" {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else if unambiguousConjunctiveAdverbs.contains(prevLower) {
                return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
            } else if sentenceAdverbsLy.contains(prevLower) {
                if wordTag != .adjective && wordTag != .verb {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            } else {
                let prevTag = tag(at: prev.offsetInLine, in: prev.line, tagger: tagger)
                if isCapitalizedName(prev.text, tag: prevTag), !nonNameOpeners.contains(prevLower), startVocativeFollowers.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            }
        }

        if let prev2 = previousWord(before: prev.range.location, word: prev.text, ns: ns), isProse(prev2.range, ns: ns, document: document) {
            let two = "\(prev2.text.lowercased()) \(prevLower)"
            if startsSentence(at: prev2.range.location, ns: ns, document: document),
               let excluded = openingTwoWordPhrases[two], !excluded.contains(wordLower) {
                return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
            }
            if let prev3 = previousWord(before: prev2.range.location, word: prev2.text, ns: ns), isProse(prev3.range, ns: ns, document: document) {
                let three = "\(prev3.text.lowercased()) \(two)"
                if startsSentence(at: prev3.range.location, ns: ns, document: document),
                   let excluded = openingThreeWordPhrases[three], !excluded.contains(wordLower) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
                if let prev4 = previousWord(before: prev3.range.location, word: prev3.text, ns: ns), isProse(prev4.range, ns: ns, document: document),
                   startsSentence(at: prev4.range.location, ns: ns, document: document),
                   "\(prev4.text.lowercased()) \(three)" == "on the other hand" {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            }
            // Direct address after a sentence-opening closing or greeting ("Thanks John for", "Good morning
            // Sam how"), decided once the word after the name is typed; not "Please welcome Sam", not in headings
            let prevTag = tag(at: prev.offsetInLine, in: prev.line, tagger: tagger)
            if isAddressedName(prev.text, tag: prevTag), continuesAfterAddress(word, tag: wordTag),
               !isInHeading(at: prev2.range.location, document: document) {
                if vocativeSingleOpeners.contains(prev2.text.lowercased()), startsSentence(at: prev2.range.location, ns: ns, document: document) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev2.range), length: 0), replacement: ",", checks: [.openingComma])
                }
                if let prev3 = previousWord(before: prev2.range.location, word: prev2.text, ns: ns), isProse(prev3.range, ns: ns, document: document),
                   vocativeTwoWordOpeners.contains("\(prev3.text.lowercased()) \(prev2.text.lowercased())"),
                   startsSentence(at: prev3.range.location, ns: ns, document: document) {
                    return TextMechanicsEdit(range: NSRange(location: NSMaxRange(prev2.range), length: 0), replacement: ",", checks: [.openingComma])
                }
            }
        }

        return nil
    }

    private static func greetingComma(word: String, at start: Int, ns: NSString, document: MarkdownDocument, tagger: TextMechanicsTagger) -> TextMechanicsEdit? {
        // Decided at the word after the name: "Hi Sam how" is address, "Hey Jude is a song" a title
        guard let name = previousWord(before: start, word: word, ns: ns),
              let greeting = previousWord(before: name.range.location, word: name.text, ns: ns),
              isProse(name.range, ns: ns, document: document), isProse(greeting.range, ns: ns, document: document),
              startsSentence(at: greeting.range.location, ns: ns, document: document),
              greetingWords.contains(greeting.text.lowercased()),
              !isInHeading(at: greeting.range.location, document: document) else { return nil }
        let nameTag = tag(at: name.offsetInLine, in: name.line, tagger: tagger)
        let wordTag = tag(at: start - (name.range.location - name.offsetInLine), in: name.line, tagger: tagger)
        guard isAddressedName(name.text, tag: nameTag), continuesAfterAddress(word, tag: wordTag) else { return nil }
        return TextMechanicsEdit(range: NSRange(location: NSMaxRange(greeting.range), length: 0), replacement: ",", checks: [.greetingComma])
    }

    // MARK: Where prose is

    /// The deepest node whose range contains `location`.
    private static func node(at location: Int, in document: MarkdownDocument) -> MarkdownNode {
        var node = document.root
        descend: while true {
            for child in node.children where NSLocationInRange(location, child.range) {
                node = child
                continue descend
            }
            return node
        }
    }

    /// The word is ordinary text in a paragraph, heading or list item: not in code, math, HTML,
    /// an address, front matter or a table, and not part of a URL, path, email, mention or tag.
    public static func isProse(_ range: NSRange, ns: NSString, document: MarkdownDocument, chat: Bool = false) -> Bool {
        guard isProseNode(at: range.location, document: document) else { return false }
        var tokenStart = range.location
        while tokenStart > 0 {
            let c = ns.character(at: tokenStart - 1)
            if c == 0x20 || c == 0x09 || c == newline { break }
            tokenStart -= 1
        }
        // Emphasis opening the token (`_word`, `**word`) isn't part of it (#899)
        while tokenStart < range.location, isEmphasisDelimiter(ns.character(at: tokenStart)) { tokenStart += 1 }
        let token = ns.substring(with: NSRange(location: tokenStart, length: NSMaxRange(range) - tokenStart))
        if token.contains("/") || token.contains("@") || token.contains("#") || token.contains("\\") || token.contains(":") || token.contains("_") {
            return false
        }
        if chat, token.contains("<") || token.contains(">") { return false } // Slack's <@user>, <#channel>, <!here>, <url|label>
        if (token as NSString).substring(to: (token as NSString).length - range.length).contains(".") { return false } // file.name, e.g.word
        return true
    }

    private static func isEmphasisDelimiter(_ c: unichar) -> Bool { c == 0x2A || c == 0x5F || c == 0x7E } // * _ ~

    /// Where the word a boundary ends stops (#899): before the closing emphasis markers right
    /// before the boundary (`*dont*`, `_know_`, `~cant~`, `**dont**`), when the same markers open
    /// a token earlier on the line; otherwise the boundary itself. Up to three markers, and only
    /// after a letter, so `snake_case_` and a lone `**` are left as they are. A port of
    /// `textMechanicsWordEnd`, reading the text rather than `MarkdownDocument`'s markers so both
    /// cores find the same word whatever the parsers make of the markers.
    public static func wordEnd(at boundary: Int, ns: NSString) -> Int {
        var end = boundary
        while end > 0, boundary - end < 3, isEmphasisDelimiter(ns.character(at: end - 1)) { end -= 1 }
        guard end < boundary, end > 0, isWordCharacter(ns.character(at: end - 1)) else { return boundary }
        let closing = ns.substring(with: NSRange(location: end, length: boundary - end))
        let opener = String(closing.reversed())
        let length = boundary - end
        var start = end
        while start > 0, isWordCharacter(ns.character(at: start - 1)) { start -= 1 }
        var at = start - length
        while at >= 0 {
            if ns.character(at: at) == newline { break }
            if ns.substring(with: NSRange(location: at, length: length)) == opener {
                let before: unichar = at > 0 ? ns.character(at: at - 1) : newline
                let after = ns.character(at: at + length)
                let opens = before == newline || before == 0x20 || before == 0x09 || before == 0x28 || before == 0x22 || before == 0x201C
                if opens, after != 0x20, after != 0x09, after != newline, !isEmphasisDelimiter(after) { return end }
            }
            at -= 1
        }
        return boundary
    }

    /// The text at `location` is a text node outside code, math, HTML, front matter, images, tables,
    /// reference definitions and autolinks.
    static func isProseNode(at location: Int, document: MarkdownDocument) -> Bool {
        var current: MarkdownNode? = node(at: location, in: document)
        guard current?.kind == .text else { return false }
        while let node = current {
            switch node.kind {
            case .code, .codeBlock, .math, .htmlInline, .htmlBlock, .frontMatter, .image, .table, .linkReferenceDefinition:
                return false
            case .link(_, _, let kind) where kind == .autolink || kind == .extendedAutolink:
                return false
            default:
                current = node.parent
            }
        }
        return true
    }

    /// Markdown still being typed that the parser can't see as code, math, a link or front matter
    /// until it's closed: an odd number of backticks or dollar signs earlier on the line, a table
    /// row, a link reference definition, a link or image address not yet closed with `)`, or
    /// front matter not yet closed with `---`.
    static func insideUnclosedSpan(before location: Int, ns: NSString) -> Bool {
        var backticks = 0
        var dollars = 0
        var i = location
        while i > 0 {
            let c = ns.character(at: i - 1)
            if c == newline { break }
            if c == 0x60 { backticks += 1 }
            if c == 0x24, i < 2 || ns.character(at: i - 2) != 0x5C { dollars += 1 }
            i -= 1
        }
        if backticks % 2 == 1 || dollars % 2 == 1 { return true }
        let linePrefix = ns.substring(with: NSRange(location: i, length: location - i))
        if linePrefix.range(of: "^[ \\t]*\\|", options: .regularExpression) != nil { return true }
        if linePrefix.range(of: "^ {0,3}\\[[^\\[\\]]+\\]:", options: .regularExpression) != nil { return true }
        if insideUnclosedLinkDestination(linePrefix as NSString) { return true }
        return insideUnclosedFrontMatter(before: location, ns: ns)
    }

    /// A `](` on the line with no matching `)` yet.
    private static func insideUnclosedLinkDestination(_ line: NSString) -> Bool {
        var inCode = false
        var depth = 0
        var i = 0
        while i < line.length {
            let c = line.character(at: i)
            if c == 0x5C { i += 2; continue }
            if c == 0x60 { inCode.toggle(); i += 1; continue }
            if !inCode {
                if depth == 0, c == 0x5D, i + 1 < line.length, line.character(at: i + 1) == 0x28 {
                    depth = 1
                    i += 2
                    continue
                } else if depth > 0 {
                    if c == 0x28 { depth += 1 } else if c == 0x29 { depth -= 1 }
                }
            }
            i += 1
        }
        return depth > 0
    }

    /// Front matter at the start of the text whose `key:` lines have begun and whose closing `---` hasn't been typed.
    private static func insideUnclosedFrontMatter(before location: Int, ns: NSString) -> Bool {
        let first: Int
        if ns.hasPrefix("---\n") { first = 4 } else if ns.hasPrefix("---\r\n") { first = 5 } else { return false }
        guard location >= first else { return false }
        var end = min(ns.length, location + 1)
        while end < ns.length, ns.character(at: end - 1) != newline { end += 1 }
        let lines = ns.substring(with: NSRange(location: first, length: end - first)).components(separatedBy: "\n")
        guard let firstLine = lines.first, firstLine.range(of: "^[A-Za-z0-9_-]+[ \\t]*:", options: .regularExpression) != nil else { return false }
        return !lines.dropFirst().contains { $0.trimmingCharacters(in: .whitespaces) == "---" || $0.trimmingCharacters(in: .whitespaces) == "..." }
    }

    // MARK: Sentences

    private static let abbreviations: Set<String> = ["e.g", "i.e", "etc", "vs", "cf", "approx", "mr", "mrs", "ms", "dr", "st", "no", "fig", "ca", "al"]

    /// The word at `start` begins a sentence: the first word of its paragraph or heading, the start
    /// of a line, or after `.`, `?` or `!` (not an abbreviation, ellipsis, decimal or initial).
    static func startsSentence(at start: Int, ns: NSString, document: MarkdownDocument) -> Bool {
        let text = node(at: start, in: document)
        var block = text.parent
        while let current = block, !current.kind.isBlock { block = current.parent }
        guard let block else { return false }
        switch block.kind {
        case .paragraph, .heading: break
        default: return false
        }
        if let first = firstText(in: block), first === text, onlyOpeningMarkup(in: ns, from: first.range.location, to: start) {
            return true
        }
        var i = start
        while i > 0 {
            let c = ns.character(at: i - 1)
            if c == 0x20 || c == 0x2A || c == 0x5F || c == 0x7E || c == 0x5B || c == 0x28 || c == 0x22 || c == 0x201C {
                i -= 1
            } else {
                break
            }
        }
        guard i > 0 else { return false }
        if ns.character(at: i - 1) == newline { return true }
        guard i < start else { return false }
        let end = ns.character(at: i - 1)
        var stop = i - 1
        if end == 0x22 || end == 0x201D || end == 0x29, stop > 0 { stop -= 1 }
        let mark = ns.character(at: stop)
        if mark == 0x3F || mark == 0x21 { return true }
        guard mark == 0x2E else { return false }
        if stop > 0 {
            let before = ns.character(at: stop - 1)
            if before == 0x2E { return false } // ellipsis
            if before >= 0x30, before <= 0x39 { return false } // a decimal
        }
        var wordStart = stop
        while wordStart > 0, isWordCharacter(ns.character(at: wordStart - 1)) || ns.character(at: wordStart - 1) == 0x2E { wordStart -= 1 }
        let previous = ns.substring(with: NSRange(location: wordStart, length: stop - wordStart)).lowercased()
        if abbreviations.contains(previous) { return false }
        if previous.count == 1 { return false } // initials: J. Smith
        return true
    }

    private static func firstText(in block: MarkdownNode) -> MarkdownNode? {
        var found: MarkdownNode?
        block.walk { node in
            if found == nil, node.kind == .text { found = node }
        }
        return found
    }

    private static func onlyOpeningMarkup(in ns: NSString, from: Int, to: Int) -> Bool {
        guard from <= to else { return false }
        for i in from..<to {
            switch ns.character(at: i) {
            case 0x20, 0x2A, 0x5F, 0x7E, 0x22, 0x201C, 0x28: continue
            default: return false
            }
        }
        return true
    }

    // MARK: Line ends

    private struct ClauseToken: Equatable {
        var text: String
        var lower: String
        var range: NSRange
    }

    /// Openers that make a question on their own: auxiliaries and contracted wh-words.
    private static let unambiguousQuestionWords: Set<String> = [
        "who's", "what's", "why's", "how's",
        "when's", "where's", "when'd", "where'd", "when'll", "where'll", "when're", "where're", "when've", "where've",
        "is", "are", "am", "was", "were", "do", "does", "did", "can", "could", "would", "should", "will", "shall",
        "may", "might", "have", "has", "had",
        "isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't", "can't", "couldn't", "won't",
        "wouldn't", "shouldn't", "mustn't", "haven't", "hasn't", "hadn't",
    ]

    /// Wh-words that open a question unless a subject pronoun follows ("What I want is …").
    private static let whPronouns: Set<String> = ["who", "what", "which", "whose", "whom"]
    private static let howModifiers: Set<String> = ["many", "much", "long", "often", "far", "old", "soon", "well", "come", "about"]
    private static let nominalSubjectPronouns: Set<String> = [
        "i", "you", "we", "they", "he", "she", "it",
        "i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
        "we're", "we've", "we'll", "we'd", "they're", "they've", "they'll", "they'd",
        "he's", "he'll", "he'd", "she's", "she'll", "she'd", "it's", "it'll", "it'd",
    ]

    private static let inversionVerbs: Set<String> = [
        "is", "are", "am", "was", "were", "isn't", "aren't", "wasn't", "weren't", "ain't",
        "do", "does", "did", "don't", "doesn't", "didn't",
        "can", "could", "will", "would", "shall", "should", "may", "might", "must",
        "can't", "couldn't", "won't", "wouldn't", "shan't", "shouldn't", "mustn't",
        "have", "has", "had", "haven't", "hasn't", "hadn't",
    ]

    private static let nonQuestionAdverbs: Set<String> = [
        "there", "here", "now", "then", "once", "only", "even", "just", "still", "already", "always", "never", "often", "sometimes",
    ]

    private static let whModifierAdverbs: Set<String> = [
        "exactly", "else", "ever", "precisely", "specifically", "roughly", "actually", "really", "typically", "usually", "normally", "generally",
    ]

    private static let whPrepositions: Set<String> = [
        "in", "on", "at", "from", "around", "under", "over", "inside", "within", "across", "along",
        "near", "by", "for", "of", "through", "throughout", "during", "after", "before", "between", "among",
    ]

    private static let whDeterminers: Set<String> = [
        "the", "this", "that", "these", "those", "a", "an", "our", "your", "my", "their", "its", "his", "her",
        "each", "every", "any", "which", "what",
    ]

    private static let imperativeAuxiliaries: Set<String> = ["do", "don't", "have"]
    private static let invertedSubjectPronouns: Set<String> = ["i", "you", "we", "they"]

    private static let irregularPastParticiples: Set<String> = [
        "been", "done", "gone", "made", "said", "had", "got", "found", "left", "built", "sent", "kept",
        "brought", "bought", "thought", "taught", "caught", "held", "lost", "met", "paid", "read", "seen",
        "set", "shut", "sold", "told", "won", "begun", "broken", "chosen", "drawn", "driven", "eaten",
        "fallen", "flown", "forgotten", "given", "grown", "hidden", "known", "ridden", "risen", "shown",
        "spoken", "stolen", "taken", "thrown", "woken", "worn", "written",
    ]

    private static func isSentenceProsePosition(at location: Int, in ns: NSString, document: MarkdownDocument) -> Bool {
        guard !insideUnclosedSpan(before: location, ns: ns) else { return false }
        var current: MarkdownNode? = node(at: location, in: document)
        while let n = current {
            switch n.kind {
            case .code, .codeBlock, .math, .htmlInline, .htmlBlock, .frontMatter, .image, .table, .tableCell, .tableRow, .linkReferenceDefinition:
                return false
            case .link(_, _, let kind):
                switch kind {
                case .autolink, .extendedAutolink:
                    return false
                case .inline, .reference:
                    if n.markers.contains(where: { NSLocationInRange(location, $0) }) {
                        return false
                    }
                }
            default:
                break
            }
            current = n.parent
        }
        return true
    }

    private static func stripLeadingQuoteMarkers(_ text: String) -> String {
        var idx = text.startIndex
        while idx < text.endIndex, text[idx] == " " || text[idx] == "\t" || text[idx] == ">" {
            idx = text.index(after: idx)
        }
        return String(text[idx...])
    }

    private static func closingSentenceStart(ns: NSString, lineStart: Int, lineEnd: Int, document: MarkdownDocument) -> Int {
        var sentenceStart = lineStart
        while sentenceStart < lineEnd {
            let c = ns.character(at: sentenceStart)
            if c == 0x20 || c == 0x09 || c == 0x3E {
                sentenceStart += 1
            } else {
                break
            }
        }
        var i = sentenceStart
        while i < lineEnd {
            let mark = ns.character(at: i)
            if mark == 0x2E || mark == 0x3F || mark == 0x21 {
                guard i > sentenceStart else { i += 1; continue }
                if mark == 0x3F || mark == 0x21,
                   i + 1 < lineEnd,
                   ns.character(at: i + 1) == 0x3F || ns.character(at: i + 1) == 0x21 {
                    i += 1
                    continue
                }
                if mark == 0x2E {
                    let prevChar = ns.character(at: i - 1)
                    if prevChar == 0x2E || (i + 1 < lineEnd && ns.character(at: i + 1) == 0x2E) {
                        i += 1
                        continue
                    }
                    if prevChar == 0x20 || prevChar == 0x09 || (prevChar >= 0x30 && prevChar <= 0x39) {
                        i += 1
                        continue
                    }
                    var prevStart = i
                    while prevStart > sentenceStart,
                          isWordCharacter(ns.character(at: prevStart - 1)) || ns.character(at: prevStart - 1) == 0x2E {
                        prevStart -= 1
                    }
                    let prevLower = ns.substring(with: NSRange(location: prevStart, length: i - prevStart)).lowercased()
                    if abbreviations.contains(prevLower) {
                        i += 1
                        continue
                    }
                    if prevLower.count == 1 && !(prevLower == "i" && prevStart >= sentenceStart + 2) {
                        i += 1
                        continue
                    }
                }
                guard isSentenceProsePosition(at: i, in: ns, document: document) else {
                    i += 1
                    continue
                }
                var after = i + 1
                while after < lineEnd {
                    let c = ns.character(at: after)
                    if c == 0x22 || c == 0x27 || c == 0x201D || c == 0x2019 || c == 0x29 || c == 0x5D || c == 0x2A || c == 0x5F || c == 0x7E {
                        after += 1
                    } else {
                        break
                    }
                }
                guard after < lineEnd, ns.character(at: after) == 0x20 || ns.character(at: after) == 0x09 else {
                    i += 1
                    continue
                }
                var next = after
                while next < lineEnd, ns.character(at: next) == 0x20 || ns.character(at: next) == 0x09 {
                    next += 1
                }
                if next < lineEnd {
                    sentenceStart = next
                    i = next
                    continue
                }
            }
            i += 1
        }
        return sentenceStart
    }

    private static func stripLinkDestinations(in text: String) -> String {
        let ns = text as NSString
        var out = ""
        var inBackticks = false
        var i = 0
        while i < ns.length {
            let c = ns.character(at: i)
            if c == 0x5C, i + 1 < ns.length {
                out += ns.substring(with: NSRange(location: i, length: 2))
                i += 2
                continue
            }
            if c == 0x60 {
                inBackticks.toggle()
                out.append("`")
                i += 1
                continue
            }
            if !inBackticks, c == 0x5D, i + 1 < ns.length, ns.character(at: i + 1) == 0x28 {
                out.append("]")
                i += 2
                var depth = 1
                while i < ns.length, depth > 0 {
                    let inner = ns.character(at: i)
                    if inner == 0x5C { i += 2; continue }
                    if inner == 0x28 { depth += 1 } else if inner == 0x29 { depth -= 1 }
                    i += 1
                }
                continue
            }
            let r = ns.rangeOfComposedCharacterSequence(at: i)
            out += ns.substring(with: r)
            i = NSMaxRange(r)
        }
        return out
    }

    private static func finalSentenceWordCount(in sentence: String) -> Int {
        stripLinkDestinations(in: sentence).split(whereSeparator: { $0 == " " || $0 == "\t" }).reduce(0) { count, token in
            let hasAlnum = token.unicodeScalars.contains { CharacterSet.alphanumerics.contains($0) }
            return count + (hasAlnum ? 1 : 0)
        }
    }

    private static func clauseTokens(in text: String) -> [ClauseToken] {
        let ns = text as NSString
        var tokens: [ClauseToken] = []
        var i = 0
        while i < ns.length {
            let c = ns.character(at: i)
            if c == 0x5C, i + 1 < ns.length {
                i += 2
                continue
            }
            if c == 0x60 {
                let start = i
                var ticks = 0
                while i < ns.length, ns.character(at: i) == 0x60 { ticks += 1; i += 1 }
                while i < ns.length {
                    if ns.character(at: i) == 0x60 {
                        var run = 0
                        while i < ns.length, ns.character(at: i) == 0x60 { run += 1; i += 1 }
                        if run == ticks { break }
                    } else {
                        i += 1
                    }
                }
                tokens.append(ClauseToken(text: "`", lower: "`", range: NSRange(location: start, length: i - start)))
                continue
            }
            if c == 0x24 {
                let start = i
                i += 1
                while i < ns.length {
                    let inner = ns.character(at: i)
                    if inner == 0x5C, i + 1 < ns.length { i += 2; continue }
                    if inner == 0x24 { i += 1; break }
                    i += 1
                }
                tokens.append(ClauseToken(text: "$", lower: "$", range: NSRange(location: start, length: i - start)))
                continue
            }
            if c == 0x5D, i + 1 < ns.length, ns.character(at: i + 1) == 0x28 {
                i += 2
                var depth = 1
                while i < ns.length, depth > 0 {
                    let inner = ns.character(at: i)
                    if inner == 0x5C { i += 2; continue }
                    if inner == 0x28 { depth += 1 } else if inner == 0x29 { depth -= 1 }
                    i += 1
                }
                continue
            }
            if isWordCharacter(c) {
                var start = i
                while i < ns.length, isWordCharacter(ns.character(at: i)) { i += 1 }
                var end = i
                while start < end, ns.character(at: start) == 0x27 || ns.character(at: start) == 0x2019 { start += 1 }
                while end > start, ns.character(at: end - 1) == 0x27 || ns.character(at: end - 1) == 0x2019 { end -= 1 }
                if end > start {
                    let range = NSRange(location: start, length: end - start)
                    let raw = ns.substring(with: range)
                    let lower = raw.replacingOccurrences(of: "’", with: "'").lowercased()
                    tokens.append(ClauseToken(text: raw, lower: lower, range: range))
                }
                continue
            }
            i += 1
        }
        return tokens
    }

    private static func topLevelCommaOffsets(in text: String) -> [Int] {
        let ns = text as NSString
        var offsets: [Int] = []
        var inBackticks = false
        var inMath = false
        var parenDepth = 0
        var bracketDepth = 0
        var inStraightQuotes = false
        var curlyQuoteDepth = 0
        var i = 0
        while i < ns.length {
            let c = ns.character(at: i)
            if c == 0x5C, i + 1 < ns.length {
                i += 2
                continue
            }
            if c == 0x60 {
                inBackticks.toggle()
            } else if !inBackticks {
                if c == 0x24 {
                    inMath.toggle()
                } else if !inMath {
                    switch c {
                    case 0x28: parenDepth += 1
                    case 0x29: if parenDepth > 0 { parenDepth -= 1 }
                    case 0x5B: bracketDepth += 1
                    case 0x5D: if bracketDepth > 0 { bracketDepth -= 1 }
                    case 0x22: inStraightQuotes.toggle()
                    case 0x201C: curlyQuoteDepth += 1
                    case 0x201D: if curlyQuoteDepth > 0 { curlyQuoteDepth -= 1 }
                    case 0x2C:
                        if parenDepth == 0 && bracketDepth == 0 && !inStraightQuotes && curlyQuoteDepth == 0 {
                            offsets.append(i)
                        }
                    default: break
                    }
                }
            }
            i += 1
        }
        return offsets
    }

    /// The words of the whole closing sentence, tagged once and only when asked for. Clauses read
    /// their tags from it by offset: a tagger reads a clause on its own differently (see GOTCHAS.md).
    private final class SentenceTags {
        private let sentence: String
        private let tagger: TextMechanicsTagger?
        private var cached: [(range: NSRange, tag: TextMechanicsWordClass)]??

        init(_ sentence: String, tagger: TextMechanicsTagger?) {
            self.sentence = sentence
            self.tagger = tagger
        }

        var tagged: [(range: NSRange, tag: TextMechanicsWordClass)]? {
            if let cached { return cached }
            let result = tagger.map { $0(sentence) }
            cached = .some(result)
            return result
        }
    }

    /// The tags of `tokens`, a clause that starts `base` UTF-16 units into the sentence.
    private static func lexicalTags(
        for tokens: [ClauseToken],
        base: Int,
        sentence: SentenceTags
    ) -> [TextMechanicsWordClass?] {
        guard let tagged = sentence.tagged else { return Array(repeating: nil, count: tokens.count) }
        return tokens.map { token in
            if token.lower == "`" || token.lower == "$" { return nil }
            let at = token.range.location + base
            return tagged.first { $0.range.location <= at && at < NSMaxRange($0.range) }?.tag
        }
    }

    private static func looksLikePastParticiple(_ word: String) -> Bool {
        word.hasSuffix("ed") || irregularPastParticiples.contains(word)
    }

    private static func hasInvertedSubject(
        _ tokens: [ClauseToken],
        base: Int,
        sentence: SentenceTags
    ) -> Bool {
        guard tokens.count >= 2 else { return false }
        if invertedSubjectPronouns.contains(tokens[1].lower) { return true }
        let tags = lexicalTags(for: tokens, base: base, sentence: sentence)
        var k = 1
        if k < tokens.count, tags[k] == .determiner || whDeterminers.contains(tokens[k].lower) { k += 1 }
        while k < tokens.count,
              tags[k] == .adjective || (tags[k] == .verb && tokens[k].lower.hasSuffix("ing") && k > 1) {
            k += 1
        }
        guard k < tokens.count,
              !inversionVerbs.contains(tokens[k].lower),
              tags[k] == .noun || tags[k] == .pronoun || tags[k] == nil || tags[k] == .other
        else { return false }
        let verbIndices = (k + 1 ..< tokens.count).filter { tags[$0] == .verb }
        guard let verbIndex = verbIndices.first else { return false }
        if tokens[0].lower == "have" {
            return looksLikePastParticiple(tokens[verbIndex].lower)
        }
        return true
    }

    /// Whether `clause`, which starts `base` UTF-16 units into the closing sentence, asks a question.
    private static func isQuestionClause(_ clause: String, base: Int, sentence: SentenceTags) -> Bool {
        let trimmed = stripLeadingQuoteMarkers(clause)
        guard let firstChar = trimmed.first else { return false }
        let base = base + (clause as NSString).length - (trimmed as NSString).length
        if firstChar == "`" || firstChar == "$" || firstChar == "<" { return false }

        let tokens = clauseTokens(in: trimmed)
        guard let first = tokens.first?.lower, !first.isEmpty else { return false }
        let second = tokens.count > 1 ? tokens[1].lower : ""
        if whPronouns.contains(first) { return !nominalSubjectPronouns.contains(second) }
        if first == "why" { return inversionVerbs.contains(second) }
        if first == "how" { return inversionVerbs.contains(second) || howModifiers.contains(second) }
        if unambiguousQuestionWords.contains(first) { return true }
        guard first == "when" || first == "where" else { return false }

        if tokens.count >= 2 && inversionVerbs.contains(tokens[1].lower) {
            return true
        }

        let nsClause = trimmed as NSString
        let commas = topLevelCommaOffsets(in: trimmed)

        if commas.count >= 2 {
            let beforeFirst = nsClause.substring(to: commas[0])
            if clauseTokens(in: beforeFirst).count == 1, commas[1] + 1 < nsClause.length {
                let afterSecond = nsClause.substring(from: commas[1] + 1)
                if !clauseTokens(in: afterSecond).isEmpty {
                    // Blank out the parenthetical so the words keep their offsets into the sentence
                    let firstEnd = NSMaxRange(tokens[0].range)
                    let padded = nsClause.substring(to: firstEnd)
                        + String(repeating: " ", count: commas[1] + 1 - firstEnd)
                        + afterSecond
                    return isQuestionClause(padded, base: base, sentence: sentence)
                }
            }
        }

        let leadingClause = commas.first.map { nsClause.substring(to: $0) } ?? trimmed
        let leadTokens = clauseTokens(in: leadingClause)
        let leadTags = lexicalTags(for: leadTokens, base: base, sentence: sentence)

        func isInvertedVerbAfterModifier(at idx: Int) -> Bool {
            guard idx + 1 < leadTokens.count else { return false }
            let verb = leadTokens[idx].lower
            guard inversionVerbs.contains(verb) else { return false }
            if verb == "do" || verb == "don't" || verb == "have" {
                let next = leadTokens[idx + 1].lower
                if invertedSubjectPronouns.contains(next) { return true }
                return idx + 2 < leadTokens.count && leadTags[(idx + 2)...].contains(.verb)
            }
            return true
        }

        if leadTokens.count >= 4 {
            let w1 = leadTokens[1].lower
            if !nonQuestionAdverbs.contains(w1),
               leadTags[1] == .adverb || whModifierAdverbs.contains(w1),
               isInvertedVerbAfterModifier(at: 2) {
                return true
            }
            if w1 != "to", leadTags[1] == .preposition || whPrepositions.contains(w1) {
                var k = 2
                if k < leadTokens.count, leadTags[k] == .determiner || whDeterminers.contains(leadTokens[k].lower) {
                    k += 1
                }
                if k < leadTokens.count, leadTags[k] == .adjective, !inversionVerbs.contains(leadTokens[k].lower) {
                    k += 1
                }
                if k < leadTokens.count,
                   !inversionVerbs.contains(leadTokens[k].lower),
                   leadTags[k] == .noun || leadTags[k] == nil || leadTags[k] == .other {
                    k += 1
                    if isInvertedVerbAfterModifier(at: k) {
                        return true
                    }
                }
            }
        }

        if let firstComma = commas.first, firstComma + 1 < nsClause.length {
            let mainClause = nsClause.substring(from: firstComma + 1)
            let mainBase = base + firstComma + 1
            let mainTokens = clauseTokens(in: mainClause)
            if let head = mainTokens.first?.lower {
                if imperativeAuxiliaries.contains(head),
                   !hasInvertedSubject(mainTokens, base: mainBase, sentence: sentence) {
                    return false
                }
                return isQuestionClause(mainClause, base: mainBase, sentence: sentence)
            }
        }

        return false
    }

    /// A full stop or question mark for the line ended at `lineEnd` (the newline): inspects only
    /// the final sentence on the line (after any mid-line `.`, `?`, or `!` sentence boundary),
    /// requires at least 4 words in that final sentence, and distinguishes declarative `"When"` /
    /// `"Where"` subordinate clauses from genuine questions.
    private static func terminalPunctuation(
        ns: NSString,
        lineEnd: Int,
        document: MarkdownDocument,
        enterEndedLine: Bool?,
        priorEdits: [TextMechanicsEdit] = [],
        tagger: TextMechanicsTagger? = nil
    ) -> TextMechanicsEdit? {
        guard lineEnd > 0 else { return nil }
        let endedLine = enterEndedLine ?? (lineEnd + 1 >= ns.length || ns.character(at: lineEnd + 1) == newline)
        guard endedLine else { return nil }
        let last = lineEnd - 1
        guard let scalar = Unicode.Scalar(ns.character(at: last)), CharacterSet.alphanumerics.contains(scalar) else { return nil }
        let text = node(at: last, in: document)
        guard text.kind == .text else { return nil }
        var paragraph = text.parent
        while let current = paragraph, current.kind != .paragraph {
            if current.kind.isBlock { return nil }
            paragraph = current.parent
        }
        guard let paragraph else { return nil }
        var ancestor = paragraph.parent
        while let current = ancestor {
            switch current.kind {
            case .listItem, .tableCell, .alert, .footnoteDefinition: return nil
            default: ancestor = current.parent
            }
        }
        guard isProse(NSRange(location: last, length: 1), ns: ns, document: document), !insideUnclosedSpan(before: last, ns: ns) else { return nil }
        var lineStart = lineEnd
        while lineStart > 0, ns.character(at: lineStart - 1) != newline { lineStart -= 1 }
        let sentenceStart = closingSentenceStart(ns: ns, lineStart: lineStart, lineEnd: lineEnd, document: document)
        let sentenceRange = NSRange(location: sentenceStart, length: lineEnd - sentenceStart)
        var resolvedNS = ns.substring(with: sentenceRange) as NSString
        let localEdits = priorEdits
            .filter { $0.range.location >= sentenceRange.location && NSMaxRange($0.range) <= NSMaxRange(sentenceRange) }
            .sorted { $0.range.location > $1.range.location }
        for edit in localEdits {
            let localRange = NSRange(location: edit.range.location - sentenceRange.location, length: edit.range.length)
            if NSMaxRange(localRange) <= resolvedNS.length {
                resolvedNS = resolvedNS.replacingCharacters(in: localRange, with: edit.replacement) as NSString
            }
        }
        let finalSentence = stripLeadingQuoteMarkers(resolvedNS as String)
        guard finalSentenceWordCount(in: finalSentence) >= 4 else { return nil }
        let sentence = SentenceTags(finalSentence, tagger: tagger)
        let replacement = isQuestionClause(finalSentence, base: 0, sentence: sentence) ? "?" : "."
        return TextMechanicsEdit(range: NSRange(location: lineEnd, length: 0), replacement: replacement, checks: [.terminalPunctuation])
    }

    // MARK: Taggers

    /// A tagger that reads words from a lexicon of lower-case words (for tests and scenarios).
    public static func lexiconTagger(_ lexicon: [String: TextMechanicsWordClass]) -> TextMechanicsTagger {
        { text in
            let ns = text as NSString
            var words: [(range: NSRange, tag: TextMechanicsWordClass)] = []
            var i = 0
            while i < ns.length {
                guard isTaggerWordCharacter(ns.character(at: i)) else { i += 1; continue }
                var end = i
                while end < ns.length, isTaggerWordCharacter(ns.character(at: end)) { end += 1 }
                let range = NSRange(location: i, length: end - i)
                words.append((range, lexicon[ns.substring(with: range).lowercased()] ?? .other))
                i = end
            }
            return words
        }
    }

    private static func isTaggerWordCharacter(_ c: unichar) -> Bool {
        if c == 0x27 || c == 0x2019 { return true }
        guard let scalar = Unicode.Scalar(c) else { return false }
        return CharacterSet.letters.contains(scalar) || CharacterSet.decimalDigits.contains(scalar)
    }

    #if canImport(NaturalLanguage)
    /// Word classes from the system's `NLTagger` (`.lexicalClass`). Pass it as `tagger`.
    public static func naturalLanguageTagger(_ text: String) -> [(range: NSRange, tag: TextMechanicsWordClass)] {
        let tagger = NLTagger(tagSchemes: [.lexicalClass])
        tagger.string = text
        var words: [(range: NSRange, tag: TextMechanicsWordClass)] = []
        tagger.enumerateTags(in: text.startIndex..<text.endIndex, unit: .word, scheme: .lexicalClass,
                             options: [.omitWhitespace, .omitPunctuation]) { tag, range in
            let wordClass: TextMechanicsWordClass
            switch tag {
            case .noun?: wordClass = .noun
            case .verb?: wordClass = .verb
            case .adjective?: wordClass = .adjective
            case .adverb?: wordClass = .adverb
            case .pronoun?: wordClass = .pronoun
            case .determiner?: wordClass = .determiner
            case .preposition?: wordClass = .preposition
            case .conjunction?: wordClass = .conjunction
            case .interjection?: wordClass = .interjection
            default: wordClass = .other
            }
            words.append((NSRange(range, in: text), wordClass))
            return true
        }
        return words
    }
    #endif
}
