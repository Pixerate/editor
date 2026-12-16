import Foundation
import PixerateContracts
import PixerateMarkdown
import XCTest

/// The text mechanics checks against the scenarios recorded from the TypeScript core
/// (`@pixerate/conformance`, `domains/text-mechanics`).
final class TextMechanicsTests: XCTestCase {
    private struct Manifest: Decodable {
        var lexicon: [String: TextMechanicsWordClass]
        var checks: [Check]
        struct Check: Decodable {
            var id: String
            var title: String
        }
    }

    private struct Scenario: Decodable {
        var name: String
        var typed: String
        var after: String?
        var suffix: String?
        var profile: String?
        var disabled: [TextMechanicsCheck]?
        var enable: [TextMechanicsCheck]?
        var spelling: [String: String]?
        var lexicon: [String: TextMechanicsWordClass]?
        var expect: Expect
        struct Expect: Decodable {
            var text: String
            var checks: [TextMechanicsCheck]
        }
    }

    private struct CheckedCase: Decodable {
        var text: String
        var boundary: Int
        var expect: Range?
        struct Range: Decodable {
            var from: Int
            var to: Int
        }
    }

    private struct FindingsCase: Decodable {
        var name: String
        var text: String
        var expect: [Finding]
        struct Finding: Decodable {
            var from: Int
            var to: Int
            var replacement: String
            var checks: [TextMechanicsCheck]
        }
    }

    private func load<T: Decodable>(_ file: String, as type: T.Type) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(contentsOf: ConformanceContracts.url("domains/text-mechanics/\(file)")))
    }

    private func options(_ scenario: Scenario, lexicon: [String: TextMechanicsWordClass]) -> TextMechanicsOptions {
        let disabled = Set(scenario.disabled ?? [])
        let enable = Set(scenario.enable ?? [])
        let spelling = scenario.spelling
        return TextMechanicsOptions(
            profile: scenario.profile == "chat" ? .chat : .prose,
            enabled: { !disabled.contains($0) && (!$0.isOffByDefault || enable.contains($0)) },
            spelling: spelling.map { table in { word, _, _ in table[word] } },
            tagger: TextMechanics.lexiconTagger(lexicon.merging(scenario.lexicon ?? [:]) { _, new in new })
        )
    }

    /// Types the scenario one code point at a time, applying every fix, as the TypeScript harness does.
    private func play(_ scenario: Scenario, lexicon: [String: TextMechanicsWordClass]) -> (text: String, checks: [TextMechanicsCheck]) {
        let suffix = scenario.suffix ?? ""
        let options = options(scenario, lexicon: lexicon)
        var text = scenario.after ?? ""
        var checks: [TextMechanicsCheck] = []
        for scalar in scenario.typed.unicodeScalars {
            let character = String(scalar)
            text += character
            let boundary = text.utf16.count - character.utf16.count
            let full = text + suffix
            let edits = TextMechanics.edits(at: boundary, in: full, document: MarkdownDocument.parse(full), options: options)
                .sorted { $0.range.location > $1.range.location }
            for edit in edits { checks += edit.checks }
            let updated = TextMechanics.apply(edits, to: full) as NSString
            text = updated.substring(to: updated.length - (suffix as NSString).length)
        }
        return (text + suffix, checks)
    }

    func testTypingScenariosMatchTheContracts() throws {
        let manifest = try load("manifest.json", as: Manifest.self)
        let scenarios = try load("typing.json", as: [Scenario].self)
        XCTAssertGreaterThan(scenarios.count, 70)
        for scenario in scenarios {
            let result = play(scenario, lexicon: manifest.lexicon)
            XCTAssertEqual(result.text, scenario.expect.text, scenario.name)
            XCTAssertEqual(result.checks, scenario.expect.checks, scenario.name)
        }
    }

    func testChecksMatchTheManifest() throws {
        let manifest = try load("manifest.json", as: Manifest.self)
        XCTAssertEqual(manifest.checks.map(\.id), TextMechanicsCheck.allCases.map(\.rawValue))
        XCTAssertEqual(manifest.checks.map(\.title), TextMechanicsCheck.allCases.map(\.title))
    }

    func testCheckedRangesMatchTheContracts() throws {
        for item in try load("checked-ranges.json", as: [CheckedCase].self) {
            let range = TextMechanics.checkedRange(at: item.boundary, in: item.text, document: MarkdownDocument.parse(item.text))
            XCTAssertEqual(range.map { [$0.location, NSMaxRange($0)] }, item.expect.map { [$0.from, $0.to] }, item.text.debugDescription)
        }
    }

    func testFindingsMatchTheContracts() throws {
        let manifest = try load("manifest.json", as: Manifest.self)
        for item in try load("findings.json", as: [FindingsCase].self) {
            let found = TextMechanics.findings(in: item.text, options: TextMechanicsOptions(tagger: TextMechanics.lexiconTagger(manifest.lexicon)))
            XCTAssertEqual(found.map(\.range.location), item.expect.map(\.from), item.name)
            XCTAssertEqual(found.map { NSMaxRange($0.range) }, item.expect.map(\.to), item.name)
            XCTAssertEqual(found.map(\.replacement), item.expect.map(\.replacement), item.name)
            XCTAssertEqual(found.map(\.checks), item.expect.map(\.checks), item.name)
        }
    }

    func testTheSystemTaggerReadsContractions() {
        // The system tagger finds every word
        let words = TextMechanics.naturalLanguageTagger("I tried but it failed")
        XCTAssertEqual(words.map(\.range.length), [1, 5, 3, 2, 6])
        #if os(macOS)
        // macOS's model gives word classes (the iOS simulator's gives none, so these are macOS-only)
        XCTAssertTrue(words.contains { $0.tag == .verb })
        // macOS's model, as Swash uses it: "id" before "like" is "I'd"; "the id field" stays. (The
        // iOS model reads "id like" differently, so the scenarios use a fixed lexicon instead.)
        let typed = "for now id like "
        let edits = TextMechanics.edits(at: (typed as NSString).length - 1, in: typed, document: MarkdownDocument.parse(typed),
                                        options: TextMechanicsOptions(tagger: TextMechanics.naturalLanguageTagger))
        XCTAssertTrue(edits.contains { $0.replacement == "I'd" }, "\(edits)")
        let noun = "the id field "
        let kept = TextMechanics.edits(at: (noun as NSString).length - 1, in: noun, document: MarkdownDocument.parse(noun),
                                       options: TextMechanicsOptions(tagger: TextMechanics.naturalLanguageTagger))
        XCTAssertFalse(kept.contains { $0.replacement == "I'd" })

        func playWithSystemTagger(_ input: String) -> String {
            let options = TextMechanicsOptions(tagger: TextMechanics.naturalLanguageTagger)
            var text = ""
            for scalar in input.unicodeScalars {
                let ch = String(scalar)
                text += ch
                let boundary = text.utf16.count - ch.utf16.count
                let edits = TextMechanics.edits(at: boundary, in: text, document: MarkdownDocument.parse(text), options: options)
                text = TextMechanics.apply(edits, to: text)
            }
            return text
        }

        XCTAssertEqual(playWithSystemTagger("Its easy to "), "It's easy to ")
        XCTAssertEqual(playWithSystemTagger("if its stable we've "), "If it's stable we've ")
        XCTAssertEqual(playWithSystemTagger("I tried, but its much "), "I tried, but it's much ")
        XCTAssertEqual(playWithSystemTagger("and its ok "), "And it's OK ")
        XCTAssertEqual(playWithSystemTagger("whether its fixes "), "Whether its fixes ")
        XCTAssertEqual(playWithSystemTagger("its old colour "), "Its old colour ")
        // `its` before a past participle waits for the next word
        XCTAssertEqual(playWithSystemTagger("its been a while "), "It's been a while ")
        XCTAssertEqual(playWithSystemTagger("How its found."), "How it's found.")
        XCTAssertEqual(playWithSystemTagger("I think its done by hand "), "I think it's done by hand ")
        XCTAssertEqual(playWithSystemTagger("its gone now "), "It's gone now ")
        XCTAssertEqual(playWithSystemTagger("its found objects "), "Its found objects ")
        XCTAssertEqual(playWithSystemTagger("its painted walls "), "Its painted walls ")
        XCTAssertEqual(playWithSystemTagger("its broken handle "), "Its broken handle ")
        XCTAssertEqual(playWithSystemTagger("I like its painted."), "I like its painted.")
        XCTAssertEqual(playWithSystemTagger("Stay with its hidden."), "Stay with its hidden.")
        XCTAssertEqual(playWithSystemTagger("Look at its own."), "Look at its own.")
        XCTAssertEqual(playWithSystemTagger("Look at its garden."), "Look at its garden.")
        // A closing quote or bracket before the stop still ends the clause
        XCTAssertEqual(playWithSystemTagger("(how its done)."), "(How it's done).")
        XCTAssertEqual(playWithSystemTagger("He asked how its found\"."), "He asked how it's found\".")
        XCTAssertEqual(playWithSystemTagger("- ill post "), "- I'll post ")
        XCTAssertEqual(playWithSystemTagger("Done. Ill check "), "Done. I'll check ")
        XCTAssertEqual(playWithSystemTagger("I feel ill when "), "I feel ill when ")
        XCTAssertEqual(playWithSystemTagger("no ill will "), "No ill will ")
        XCTAssertEqual(playWithSystemTagger("Id like "), "I'd like ")
        XCTAssertEqual(playWithSystemTagger("Id rather "), "I'd rather ")
        XCTAssertEqual(playWithSystemTagger("How does it work? That is the whole point\n"), "How does it work? That is the whole point.\n")
        XCTAssertEqual(playWithSystemTagger("When a sentence finishes, the editor keeps pace\n"), "When a sentence finishes, the editor keeps pace.\n")
        XCTAssertEqual(playWithSystemTagger("When does a sentence finish\n"), "When does a sentence finish?\n")
        XCTAssertEqual(playWithSystemTagger("When exactly did the build fail\n"), "When exactly did the build fail?\n")
        XCTAssertEqual(playWithSystemTagger("Where in the world is Carmen\n"), "Where in the world is Carmen?\n")
        XCTAssertEqual(playWithSystemTagger("When, if ever, does this happen\n"), "When, if ever, does this happen?\n")
        XCTAssertEqual(playWithSystemTagger("When in doubt, do the simplest thing\n"), "When in doubt, do the simplest thing.\n")
        XCTAssertEqual(playWithSystemTagger("When in doubt, do you call me\n"), "When in doubt, do you call me?\n")
        XCTAssertEqual(playWithSystemTagger("Where possible, have the build run tests\n"), "Where possible, have the build run tests.\n")

        XCTAssertEqual(playWithSystemTagger("yes that's right "), "Yes, that's right ")
        XCTAssertEqual(playWithSystemTagger("no i don't know "), "No, I don't know ")
        XCTAssertEqual(playWithSystemTagger("no problem here "), "No problem here ")
        XCTAssertEqual(playWithSystemTagger("well we tried "), "Well, we tried ")
        XCTAssertEqual(playWithSystemTagger("well done "), "Well done ")
        XCTAssertEqual(playWithSystemTagger("however the plan failed "), "However, the plan failed ")
        XCTAssertEqual(playWithSystemTagger("however hard we tried "), "However hard we tried ")
        XCTAssertEqual(playWithSystemTagger("therefore it works "), "Therefore, it works ")
        XCTAssertEqual(playWithSystemTagger("of course we can "), "Of course, we can ")
        XCTAssertEqual(playWithSystemTagger("in fact it works "), "In fact, it works ")
        XCTAssertEqual(playWithSystemTagger("for example we see "), "For example, we see ")
        XCTAssertEqual(playWithSystemTagger("thanks John for the help "), "Thanks, John for the help ")
        XCTAssertEqual(playWithSystemTagger("thanks for now "), "Thanks for now ")
        XCTAssertEqual(playWithSystemTagger("hi Sam how are you "), "Hi, Sam how are you ")
        XCTAssertEqual(playWithSystemTagger("hey Alex how are you "), "Hey, Alex how are you ")
        XCTAssertEqual(playWithSystemTagger("good morning Sam how are you "), "Good morning, Sam how are you ")
        XCTAssertEqual(playWithSystemTagger("yes of course "), "Yes, of course ")
        XCTAssertEqual(playWithSystemTagger("please welcome Sam "), "Please welcome Sam ")
        XCTAssertEqual(playWithSystemTagger("I finished the draft and I sent it to Sam "), "I finished the draft, and I sent it to Sam ")
        XCTAssertEqual(playWithSystemTagger("It was late so we left "), "It was late, so we left ")
        XCTAssertEqual(playWithSystemTagger("I went home and slept "), "I went home and slept ")
        XCTAssertEqual(playWithSystemTagger("I finally read the book and the article you sent "), "I finally read the book and the article you sent ")
        XCTAssertEqual(playWithSystemTagger("The meeting ran long and the team missed the train "), "The meeting ran long, and the team missed the train ")

        // Correct text the comma checks must leave unchanged (the writing partner applies them unasked)
        for kept in [
            "However you look at it ",
            "However we do it ",
            "However strongly you feel ",
            "Yes votes won ",
            "Oh no that is bad ",
            "Sam thanks you ",
            "Management thanks everyone ",
            "Hello World is a program ",
            "Hey Jude is a song ",
            "Hey Jude Band played ",
            "# Hello World\n",
            "# Hi Sam how are you ",
            "Welcome Home everyone ",
            "Welcome Home is a film ",
            "Good Luck Charms are popular ",
            "We set up a small fund for the families affected by the fire ",
            "She donated her old books for the children enrolled in the program ",
            "You can pay by card at the front desk or the forms provided online ",
            "I read the whole long email and the report attached to it was useful ",
            "I wrote the report quickly so I could leave early ",
            "I don't need an account or an internet connection to quickly get started ",
        ] {
            XCTAssertEqual(playWithSystemTagger(kept), kept)
        }
        #endif

        // iOS Simulator nil / .other tagger fallback checks (SWA-116)
        func playWithTagger(_ input: String, tagger: TextMechanicsTagger?) -> String {
            let options = TextMechanicsOptions(tagger: tagger)
            var text = ""
            for scalar in input.unicodeScalars {
                let ch = String(scalar)
                text += ch
                let boundary = text.utf16.count - ch.utf16.count
                let edits = TextMechanics.edits(at: boundary, in: text, document: MarkdownDocument.parse(text), options: options)
                text = TextMechanics.apply(edits, to: text)
            }
            return text
        }
        let emptyTagger: TextMechanicsTagger = { _ in [] }
        let otherTagger: TextMechanicsTagger = TextMechanics.lexiconTagger([:])
        for tagger in [nil, emptyTagger, otherTagger] as [TextMechanicsTagger?] {
            XCTAssertEqual(playWithTagger("When a sentence finishes, it keeps pace\n", tagger: tagger), "When a sentence finishes, it keeps pace.\n")
            XCTAssertEqual(playWithTagger("Where in the world is Carmen\n", tagger: tagger), "Where in the world is Carmen?\n")
            XCTAssertEqual(playWithTagger("When, if ever, does this happen\n", tagger: tagger), "When, if ever, does this happen?\n")
            XCTAssertEqual(playWithTagger("When exactly did the build fail\n", tagger: tagger), "When exactly did the build fail?\n")
            XCTAssertEqual(playWithTagger("When in doubt, do the simplest thing\n", tagger: tagger), "When in doubt, do the simplest thing.\n")
            XCTAssertEqual(playWithTagger("When in doubt, do you call me\n", tagger: tagger), "When in doubt, do you call me?\n")
            XCTAssertEqual(playWithTagger("When `foo` is nil, return early\n", tagger: tagger), "When `foo` is nil, return early.\n")
            // Wh-words open a statement when a subject pronoun follows, a question when an auxiliary does
            XCTAssertEqual(playWithTagger("What I want is a quiet weekend\n", tagger: tagger), "What I want is a quiet weekend.\n")
            XCTAssertEqual(playWithTagger("How I wish we had stayed longer\n", tagger: tagger), "How I wish we had stayed longer.\n")
            XCTAssertEqual(playWithTagger("Why we left early is still a mystery\n", tagger: tagger), "Why we left early is still a mystery.\n")
            XCTAssertEqual(playWithTagger("What did you think of the film\n", tagger: tagger), "What did you think of the film?\n")
            XCTAssertEqual(playWithTagger("How many people came to the talk\n", tagger: tagger), "How many people came to the talk?\n")
        }

        // The tagger reads the whole closing sentence once, never a clause on its own
        var tagged: [String] = []
        let recordingTagger: TextMechanicsTagger = { text in
            tagged.append(text)
            return []
        }
        _ = playWithTagger("He left. When in doubt, do the simplest thing\n", tagger: recordingTagger)
        XCTAssertTrue(tagged.contains("When in doubt, do the simplest thing"))
        XCTAssertFalse(tagged.contains("When in doubt"))
        XCTAssertFalse(tagged.contains(" do the simplest thing"))
    }
}
