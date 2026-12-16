/**
 * The `text-mechanics` domain of `@pixerate/conformance` (#892): typing scenarios that another
 * implementation of the text mechanics checks (the Swift port in PixerateMarkdown) must
 * reproduce exactly. Each scenario types text one character at a time after `after` (and
 * before `suffix`), applying every fix as an editor would, with a fixed word-class lexicon in
 * place of a real tagger and a fixed spelling table in place of a spell checker.
 */
import {
	applyTextMechanicsEdits,
	textMechanicsCheckedRange,
	textMechanicsEditsAt,
	textMechanicsFindings,
	TEXT_MECHANICS_CHECKS,
	TEXT_MECHANICS_OFF_BY_DEFAULT,
	type TextMechanicsCheckId,
	type TextMechanicsTagger,
	type TextMechanicsWordClass
} from './text-mechanics.js';

export interface TextMechanicsScenario {
	name: string;
	/** What is typed, one character (code point) at a time. */
	typed: string;
	/** Text before the caret when typing starts. */
	after?: string;
	/** Text after the caret, which stays. */
	suffix?: string;
	profile?: 'prose' | 'chat';
	/** Checks turned off. */
	disabled?: TextMechanicsCheckId[];
	/** Checks that are off by default (typography), turned on. */
	enable?: TextMechanicsCheckId[];
	/** Spelling corrections by exact word; none means no spell checker. */
	spelling?: Record<string, string>;
	/** Word classes for this scenario, over `TEXT_MECHANICS_LEXICON` (lower-case words). */
	lexicon?: Record<string, TextMechanicsWordClass>;
}

/**
 * The word classes a tagger would give the scenarios' words. Real taggers read context; the
 * scenarios that need a word read differently ("the id field" against "id like") override it.
 */
export const TEXT_MECHANICS_LEXICON: Readonly<Record<string, TextMechanicsWordClass>> = {
	a: 'determiner',
	the: 'determiner',
	this: 'determiner',
	that: 'determiner',
	i: 'pronoun',
	it: 'pronoun',
	me: 'pronoun',
	we: 'pronoun',
	you: 'pronoun',
	nothing: 'pronoun',
	is: 'verb',
	was: 'verb',
	be: 'verb',
	have: 'verb',
	tried: 'verb',
	failed: 'verb',
	works: 'verb',
	going: 'verb',
	feel: 'verb',
	know: 'verb',
	think: 'verb',
	see: 'verb',
	really: 'adverb',
	not: 'adverb',
	now: 'adverb',
	there: 'adverb',
	soon: 'adverb',
	well: 'adverb',
	for: 'preposition',
	about: 'preposition',
	in: 'preposition',
	to: 'preposition',
	but: 'conjunction',
	and: 'conjunction',
	ok: 'adjective',
	good: 'adjective',
	fine: 'adjective',
	cheap: 'adjective',
	red: 'adjective',
	blue: 'adjective',
	best: 'adjective',
	slow: 'adjective',
	own: 'adjective',
	empty: 'adjective',
	tail: 'noun',
	colour: 'noun',
	day: 'noun',
	today: 'noun',
	field: 'noun',
	time: 'noun',
	dog: 'noun',
	like: 'verb',
	id: 'verb',
	ill: 'pronoun',
	does: 'verb',
	finish: 'verb',
	finishes: 'verb',
	keeps: 'verb',
	point: 'noun',
	whole: 'adjective',
	fixes: 'verb',
	are: 'verb',
	easy: 'adjective',
	add: 'verb',
	much: 'adjective',
	harder: 'adverb',
	stable: 'adjective',
	old: 'adjective',
	watch: 'verb',
	graphs: 'noun',
	post: 'verb',
	report: 'noun',
	check: 'verb',
	tomorrow: 'noun',
	will: 'verb',
	effects: 'noun',
	rather: 'adverb',
	still: 'adverb',
	help: 'verb',
	its: 'determiner',
	did: 'verb',
	happened: 'verb',
	return: 'verb',
	early: 'adverb',
	doubt: 'noun',
	simplest: 'adjective',
	thing: 'noun',
	break: 'verb',
	build: 'noun',
	possible: 'adjective',
	run: 'verb',
	tests: 'noun',
	exactly: 'adverb',
	fail: 'verb',
	world: 'noun',
	ever: 'adverb',
	happen: 'verb',
	call: 'verb',
	stops: 'verb',
	rain: 'noun',
	builds: 'noun',
	finished: 'verb',
	everyone: 'pronoun',
	went: 'verb',
	next: 'adjective',
	release: 'noun',
	coming: 'verb',
	keyword: 'noun',
	left: 'verb',
	said: 'verb',
	done: 'adjective'
};

/** A tagger that reads words from a lexicon (for scenarios and tests). */
export function lexiconTagger(lexicon: Readonly<Record<string, TextMechanicsWordClass>>): TextMechanicsTagger {
	return (text) =>
		Array.from(text.matchAll(/[\p{L}\p{N}'’]+/gu), (m) => ({
			from: m.index!,
			to: m.index! + m[0].length,
			tag: lexicon[m[0].toLowerCase()] ?? 'other'
		}));
}

/** Plays a scenario: the text it leaves and the checks that fired, in order. */
export function runTextMechanicsScenario(scenario: TextMechanicsScenario): {
	text: string;
	checks: TextMechanicsCheckId[];
} {
	const suffix = scenario.suffix ?? '';
	const tagger = lexiconTagger({
		...TEXT_MECHANICS_LEXICON,
		...scenario.lexicon
	});
	const spelling = scenario.spelling ? (word: string) => scenario.spelling![word] : undefined;
	const disabled = new Set(scenario.disabled ?? []);
	let text = scenario.after ?? '';
	const checks: TextMechanicsCheckId[] = [];
	for (const ch of Array.from(scenario.typed)) {
		text += ch;
		const boundary = text.length - ch.length;
		const full = text + suffix;
		const edits = textMechanicsEditsAt(full, boundary, {
			profile: scenario.profile,
			enabled: (c) => !disabled.has(c) && (!TEXT_MECHANICS_OFF_BY_DEFAULT.has(c) || (scenario.enable ?? []).includes(c)),
			spelling,
			tagger
		}).sort((a, b) => b.from - a.from);
		for (const edit of edits) checks.push(...edit.checks);
		const updated = applyTextMechanicsEdits(full, edits);
		text = updated.slice(0, updated.length - suffix.length);
	}
	return { text: text + suffix, checks };
}

const TYPOGRAPHY: TextMechanicsCheckId[] = ['curly-quotes', 'dashes', 'ellipses'];

const FAKE_SPELLING = {
	becuase: 'because',
	teh: 'the',
	happenign: 'happening',
	Becuase: 'Because'
};

/** The scenarios, from Swash's writing partner tests. */
export const TEXT_MECHANICS_SCENARIOS: readonly TextMechanicsScenario[] = [
	// Capital I and contractions
	{ name: 'capital I', typed: 'so i think ' },
	{ name: "i'm", typed: "Then i'm off " },
	{ name: 'a contraction', typed: 'I dont know ' },
	{ name: 'a contraction before a comma', typed: 'It doesnt matter, ' },
	{ name: 'a capitalised contraction', typed: 'Dont go ' },
	{ name: 'an upper-case contraction', typed: 'DONT STOP ' },
	{ name: 'im', typed: 'Well im here ' },
	{
		name: 'real words without an apostrophe stay',
		typed: 'Its fine, well see '
	},
	{ name: 'its before an adverb', typed: 'its really interesting ' },
	{ name: 'its before a determiner', typed: 'I think its a good day ' },
	{ name: 'its before a verb', typed: 'its going well ' },
	{ name: 'Its before not', typed: 'Its not fine ' },
	{ name: 'its before a pronoun', typed: 'I know its me ' },
	{ name: 'its before a noun stays', typed: 'The dog wagged its tail ' },
	{ name: 'Its before a noun stays', typed: 'Its colour is red ' },
	{ name: 'its before an adjective stays', typed: 'in its own way ' },
	{ name: 'its about stays', typed: 'its about time ' },
	{ name: 'its in code stays', typed: 'See `its really` ' },
	{ name: 'wont stays', typed: 'The wont of it ' },
	{ name: 'mixed case stays', typed: 'iPhone is here ' },
	{ name: 'a name stays', typed: 'Ask McDonalds now ' },
	{
		name: 'its before an unknown word stays',
		typed: 'its really here ',
		lexicon: { really: 'other' }
	},

	// Capitals at the start of sentences
	{ name: 'after a full stop', typed: 'hello world. this is it ' },
	{ name: 'after ? and !, and OK', typed: 'Really? yes! ok ' },
	{ name: 'not after an abbreviation', typed: 'See e.g. this one ' },
	{ name: 'not after a decimal', typed: 'It costs 3.50 today ' },
	{ name: 'not after an ellipsis', typed: 'Wait... and then ' },
	{ name: 'not after an initial', typed: 'Ask J. smith ' },
	{ name: 'after a closing quote', typed: 'He said "done." then left ' },
	{ name: 'each line is a sentence', typed: 'first line\nsecond line ' },
	{ name: 'a heading', typed: '# hello there ' },
	{ name: 'a list item', typed: '- buy milk ' },
	{ name: 'a quote', typed: '> quoted text ' },
	{ name: 'closed bold that starts a paragraph gets its capital', typed: '**bold** start ' },
	{ name: 'bold being typed', typed: '**bold start ' },
	// The word inside closing emphasis markers, never the markers (#899)
	{ name: 'a word inside closing bold', typed: 'I **dont** care ' },
	{ name: 'a word inside closing underscores', typed: '_i dont know_ ' },
	{ name: 'closing underscores inside an identifier stay', typed: 'see snake_case_name_ now ' },

	// Never in code, math, links' addresses, HTML or URLs
	{ name: 'a code span', typed: '`dont i` ' },
	{ name: 'a code block', typed: '```\ndont i \n' },
	{ name: 'math', typed: '$x i y$ ' },
	{ name: 'a URL', typed: 'See https://example.com/dont i ' },
	{ name: 'an email', typed: 'Mail me@dont.com ' },
	{ name: 'a tag', typed: 'Tag #dont here ' },
	{ name: 'an identifier', typed: 'A file_dont name ' },
	{ name: 'HTML', typed: '<span>dont</span> ' },
	{ name: 'a table', typed: '| a | b |\n|---|---|\n| dont | i |' },

	// Full stops and question marks when Enter ends a line
	{ name: 'a full stop', typed: 'this is a whole sentence\n' },
	{
		name: 'a full stop, then a blank line',
		typed: 'this is a whole sentence\n\n'
	},
	{ name: 'a question mark', typed: 'how does this work then\n' },
	{ name: 'too short', typed: 'Too short\n\n' },
	{ name: 'already punctuated', typed: 'Already done here, really.\n\n' },
	{
		name: 'only the long line',
		typed: 'roses are red\nviolets are blue now\n'
	},
	{
		name: 'three lines',
		typed: "It's really interesting becuase I dont know how to do this any more\nwhat could be happenign here\nthis should be capitilised but isnt\n"
	},
	{ name: 'three words get no full stop', typed: 'ends in isnt\n' },
	{
		name: 'Enter that splits a line adds nothing',
		typed: '\n',
		after: 'Split this line here and',
		suffix: ' there'
	},
	{ name: 'not in a list item', typed: '- a list item with words\n\n' },
	{ name: 'not in a heading', typed: '# A heading with four words\n\n' },
	{ name: 'not after code', typed: 'Ends with a `code span`\n\n' },
	{
		name: 'not after a link',
		typed: 'It ends with a [link here](https://x.y)\n\n'
	},

	// Chat
	{
		name: 'chat keeps capitals and full stops out',
		typed: 'ok so i dont know\n\n',
		profile: 'chat'
	},

	// The rest of the document is untouched
	{ name: 'after a paragraph', typed: 'so i ', after: 'Intro.\n\n' },
	{
		name: 'between paragraphs',
		typed: 'dont ',
		after: 'Para one.\n\n',
		suffix: '\n\nPara two.'
	},

	// Spelling
	{
		name: 'spelling',
		typed: 'teh dog was there becuase i said so\n',
		spelling: FAKE_SPELLING
	},
	{
		name: 'spelling, then a capital',
		typed: 'becuase ',
		spelling: FAKE_SPELLING
	},
	{
		name: 'no spelling in code',
		typed: 'see `becuase` ',
		spelling: FAKE_SPELLING
	},
	{
		name: 'spelling off',
		typed: 'teh ',
		spelling: FAKE_SPELLING,
		disabled: ['spelling']
	},
	{
		name: 'no spelling for two-letter words',
		typed: 'ab ',
		spelling: { ab: 'an' }
	},
	{
		name: 'no spelling for mixed case',
		typed: 'McDonlads ',
		spelling: { McDonlads: 'McDonalds' }
	},
	{
		name: 'no corrections that split a word',
		typed: 'hte ',
		spelling: { hte: 'the end' }
	},

	// Markdown still being typed (Pixerate/Swash#121)
	{ name: 'a table row before its delimiter', typed: '| dont | i |\n|---|---|\n' },
	{ name: 'front matter being typed', typed: '---\ntitle: dont i\n---\n' },
	{ name: "an image's title", typed: '![alt](img.png "dont i") ' },
	{ name: 'a reference definition', typed: '[ref]: https://x.y "dont i"\n' },

	// Typography, when turned on
	{ name: 'curly quotes', typed: '"hello" she said ', enable: TYPOGRAPHY },
	{ name: 'a curly apostrophe', typed: "don't stop ", enable: TYPOGRAPHY },
	{ name: 'a contraction with a curly apostrophe', typed: 'dont stop ', enable: TYPOGRAPHY },
	{ name: 'an en dash', typed: 'wait -- what ', enable: TYPOGRAPHY },
	{ name: 'an em dash', typed: 'a long---winded day ', enable: TYPOGRAPHY },
	{ name: 'an em dash between words', typed: 'it works--mostly ', enable: TYPOGRAPHY },
	{ name: 'not a --flag', typed: 'use --verbose here ', enable: TYPOGRAPHY },
	{ name: 'an ellipsis', typed: 'Wait... and then ', enable: TYPOGRAPHY },
	{ name: 'single quotes and an apostrophe', typed: "it's 'quoted' text ", enable: TYPOGRAPHY },
	{ name: 'no typography in code', typed: "see `don't` ", enable: TYPOGRAPHY },
	{ name: 'quotes around a sentence end', typed: 'he said "done." then left ', enable: TYPOGRAPHY },
	{ name: "it's with a curly apostrophe", typed: 'its really odd ', enable: TYPOGRAPHY },
	{ name: 'typography is off by default', typed: 'wait -- "what" ' },

	// Chat
	{ name: 'chat shorthand is not spelling', typed: 'lol teh cat ', profile: 'chat', spelling: { lol: 'LOL', teh: 'the' } },
	{ name: "chat leaves Slack's syntax alone", typed: 'ping <!here> dont ', profile: 'chat' },
	{ name: 'chat: a word inside Slack bold', typed: '*dont* ', profile: 'chat' },
	{ name: 'chat: words inside Slack italics', typed: '_i dont know_ ', profile: 'chat' },
	{ name: 'chat: a word inside Slack strikethrough', typed: '~cant~ ', profile: 'chat' },
	{ name: 'chat: double underscores are emphasis', typed: '__dont__ ', profile: 'chat' },
	{ name: 'chat: an identifier with an underscore stays', typed: 'file_dont ', profile: 'chat' },
	{ name: 'no typography in chat', typed: 'wait -- dont ', profile: 'chat', enable: TYPOGRAPHY },

	// Checks turned off
	{ name: 'contractions off', typed: 'so i dont ', disabled: ['contractions'] },

	// OK, I'd and I'll, and commas before "but"
	{
		name: "OK, a comma and I'd",
		typed: 'this is ok but for now id like to see what can be done to make it better\n'
	},
	{ name: "I'll", typed: 'ill be there soon ' },
	{
		name: 'ill as an adjective stays',
		typed: 'I feel ill today ',
		lexicon: { ill: 'adjective' }
	},
	{
		name: 'id as a noun stays',
		typed: 'the id field is empty ',
		lexicon: { id: 'noun' }
	},
	{ name: 'a comma before but', typed: 'I tried but it failed ' },
	{ name: 'no comma between adjectives', typed: 'it was cheap but good ' },
	{ name: 'no comma in not … but', typed: 'not red but blue ' },
	{ name: 'no comma in nothing but', typed: 'I have nothing but the best ' },
	{ name: 'no second comma', typed: 'It works, but it is slow ' },
	{ name: 'Ok stays', typed: 'Ok so ' },

	// Disambiguated its/it's, ill/I'll, id/I'd and closing-sentence terminal punctuation (SWA-40)
	{ name: 'its before a plural-noun verb homograph stays', typed: 'whether its fixes are ' },
	{ name: 'Its before a predicative adjective + to', typed: 'Its easy to add ' },
	{ name: 'its before a predicative adjective + pronoun contraction', typed: 'if its stable weve ' },
	{ name: 'its before much', typed: 'I tried but its much harder ' },
	{ name: 'its before ok', typed: 'I tried and its ok ' },
	{ name: 'its before a line-ending adjective', typed: 'I think its fine\n' },
	{ name: 'its before an attributive adjective + noun stays', typed: 'its old colour is red ' },
	{ name: 'its been', typed: 'its been a while ' },
	{ name: 'its before a participle at a clause end', typed: 'how its found.', lexicon: { found: 'verb' } },
	{ name: 'its before a participle + preposition', typed: 'I think its done by hand ' },
	{ name: 'its before a participle + noun stays', typed: 'its found objects ', lexicon: { found: 'verb', objects: 'noun' } },
	{ name: 'its before a regular participle + noun stays', typed: 'its painted walls ', lexicon: { painted: 'verb', walls: 'noun' } },
	{ name: 'its after a verb and before a participle stays', typed: 'I like its painted.', lexicon: { painted: 'verb' } },
	{ name: 'its before a participle and a closing quote', typed: 'he asked how its found".', lexicon: { found: 'verb' } },
	{ name: 'its before a participle and a closing bracket', typed: '(how its done).' },
	{ name: 'question then declarative statement gets a full stop', typed: 'How does this work? That is the whole point\n' },
	{ name: 'subordinate When clause gets a full stop', typed: 'when a sentence finishes, it keeps pace\n' },
	{ name: 'interrogative When question gets a question mark', typed: 'when does a sentence finish\n' },
	{ name: 'feel ill before when stays ill', typed: 'I feel ill when it fails ' },
	{ name: 'no ill will stays ill', typed: 'no ill will here ' },
	{ name: 'ill effects stays ill', typed: 'ill effects are rare ', lexicon: { ill: 'adjective' } },
	{ name: 'subject ill before bare verb when tagged adjective', typed: '- ill post the report ', lexicon: { ill: 'adjective' } },
	{ name: 'sentence-start ill before bare verb when tagged noun', typed: 'Done. ill check tomorrow ', lexicon: { ill: 'noun' } },
	{ name: 'chat: subject id before like when tagged interjection', typed: 'id like to help ', profile: 'chat', lexicon: { id: 'interjection', like: 'interjection' } },
	{ name: 'subject Id before rather when tagged noun', typed: 'id rather wait here ', lexicon: { id: 'noun' } },
	{ name: 'user id before is stays id', typed: 'user id is empty ', lexicon: { id: 'pronoun' } },

	// Final-sentence boundary scanning & When/Where clause disambiguation (SWA-116)
	{ name: 'non-leading I. splits sentence into a question', typed: 'It was I. Where did everyone go\n' },
	{ name: 'quoted question before declarative statement gets a full stop', typed: 'He said "Done?!" then he left early\n' },
	{ name: 'inline code how opener gets a full stop', typed: '`how` IS a keyword here\n' },
	{ name: 'closing sentence under four words gets no terminal punctuation', typed: 'How does this work? Too short\n' },
	{ name: 'I. Asimov stays a single sentence', typed: 'Ask I. Asimov why this happened\n' },
	{ name: 'question mark inside link title is ignored', typed: 'How about [guide](https://example.com "Wait? Here") today\n' },
	{ name: 'question mark inside inline code is ignored', typed: 'See `a? b` when this runs\n' },
	{ name: 'blockquote subordinate When clause gets a full stop', typed: '> when a sentence finishes, it keeps pace\n' },
	{ name: 'When with inline code placeholder and comma imperative gets a full stop', typed: 'when `foo` is nil, return early\n' },
	{ name: 'When in doubt, do command gets a full stop', typed: 'when in doubt, do the simplest thing\n' },
	{ name: "When in doubt, don't command gets a full stop", typed: 'when in doubt, dont break the build\n' },
	{ name: 'Where possible, have command gets a full stop', typed: 'where possible, have the build run tests\n' },
	{ name: "contracted When's question gets a question mark", typed: "when's the next release coming\n" },
	{ name: 'adverb-modified When question gets a question mark', typed: 'when exactly did the build fail\n' },
	{ name: 'prepositional Where question gets a question mark', typed: 'where in the world is Carmen\n' },
	{ name: 'parenthetical When, if ever, question gets a question mark', typed: 'when, if ever, does this happen\n' },
	{ name: 'When in doubt, inverted do you question gets a question mark', typed: 'when in doubt, do you call me\n' },
	{ name: 'When clause before inverted have participle question gets a question mark', typed: 'when the rain stops, have the builds finished\n' },
	{ name: 'What before a subject pronoun opens a statement', typed: 'what I want is a quiet weekend\n' },
	{ name: 'Who before a subject pronoun opens a statement', typed: 'who you know matters more than skill\n' },
	{ name: 'How before a subject pronoun opens a statement', typed: 'how I wish we had stayed longer\n' },
	{ name: 'Why without an auxiliary opens a statement', typed: 'why we left early is still a mystery\n' },
	{ name: 'What before an auxiliary asks a question', typed: 'what did you think of the film\n' },
	{ name: 'How many asks a question', typed: 'how many people came to the talk\n' },
	// Opening words, conjunctive adverbs, direct address and greeting commas (SWA-101)
	{ name: 'opening Yes gets a comma', typed: "yes that's right ", lexicon: { yes: 'interjection', "that's": 'pronoun', right: 'adjective' } },
	{ name: 'opening No before pronoun gets a comma', typed: 'no i think ', lexicon: { no: 'interjection' } },
	{ name: 'No problem stays without a comma', typed: 'no problem here ', lexicon: { no: 'determiner', problem: 'noun', here: 'adverb' } },
	{ name: 'opening Well before pronoun gets a comma', typed: 'well we tried ', lexicon: { well: 'interjection' } },
	{ name: 'Well done stays without a comma', typed: 'well done ', lexicon: { done: 'adjective' } },
	{ name: 'opening However gets a comma', typed: 'however the plan failed ', lexicon: { however: 'adverb', plan: 'noun' } },
	{ name: 'However hard stays without a comma', typed: 'however hard we tried ', lexicon: { however: 'adverb', hard: 'adjective' } },
	{ name: 'opening Therefore gets a comma', typed: 'therefore it works ', lexicon: { therefore: 'adverb' } },
	{ name: 'opening Of course gets a comma', typed: 'of course we can ', lexicon: { of: 'preposition', course: 'noun', can: 'verb' } },
	{ name: 'opening In fact gets a comma', typed: 'in fact it works ', lexicon: { fact: 'noun' } },
	{ name: 'opening For example gets a comma', typed: 'for example we see ', lexicon: { example: 'noun' } },
	{ name: 'direct address Thanks John gets a comma', typed: 'thanks John for the help ', lexicon: { thanks: 'noun', john: 'noun' } },
	{ name: 'Thanks for stays without a comma', typed: 'thanks for now ', lexicon: { thanks: 'noun' } },
	{ name: 'greeting Hi Sam gets a comma', typed: 'hi Sam how are you ', lexicon: { hi: 'interjection', sam: 'noun' } },
	{ name: 'greeting disabled keeps Hi Sam', typed: 'hi Sam how are you ', disabled: ['greeting-comma'], lexicon: { hi: 'interjection', sam: 'noun' } },
	{ name: 'opening-comma disabled keeps However', typed: 'however the plan failed ', disabled: ['opening-comma'], lexicon: { however: 'adverb', plan: 'noun' } },
	{ name: 'chat keeps opening and greeting commas out', typed: 'yes i know. hi Sam how are you ', profile: 'chat', lexicon: { yes: 'interjection', hi: 'interjection', sam: 'noun' } },
	{ name: 'direct address Good morning Sam gets a comma', typed: 'good morning Sam how are you ', lexicon: { good: 'adjective', morning: 'noun', sam: 'noun' } },
	{ name: 'opening name before please gets a comma', typed: 'Sam please wait ', lexicon: { sam: 'noun', please: 'interjection', wait: 'verb' } },
	{ name: 'welcome mid-sentence keeps the name without a comma', typed: 'please welcome Sam to the team ', lexicon: { welcome: 'verb', sam: 'noun' } },
	{ name: 'Good luck Monday stays without a comma', typed: 'good luck Monday ', lexicon: { good: 'adjective', luck: 'noun', monday: 'noun' } },
	{ name: 'opening noun before a pronoun stays without a comma', typed: 'people we met ', lexicon: { people: 'noun', we: 'pronoun', met: 'verb' } },
	{ name: 'greeting before an untagged name gets a comma', typed: 'hey Alex how are you ', lexicon: { hey: 'interjection' } },
	// Opening and greeting commas that must not fire on correct text
	{ name: 'However you look at it stays without a comma', typed: 'however you look at it ', lexicon: { however: 'adverb', look: 'verb' } },
	{ name: 'However we do it stays without a comma', typed: 'however we do it ', lexicon: { however: 'adverb', do: 'verb' } },
	{ name: 'However strongly stays without a comma', typed: 'however strongly you feel ', lexicon: { however: 'adverb', strongly: 'adverb' } },
	{ name: 'opening Yes before of course gets a comma', typed: 'yes of course ', lexicon: { yes: 'interjection', of: 'preposition', course: 'noun' } },
	{ name: 'Yes votes stays without a comma', typed: 'yes votes won ', lexicon: { yes: 'interjection', votes: 'noun', won: 'verb' } },
	{ name: 'Oh no stays without a comma', typed: 'oh no that is bad ', lexicon: { oh: 'interjection', no: 'interjection', bad: 'adjective' } },
	{ name: 'opening name before thanks stays without a comma', typed: 'Sam thanks you ', lexicon: { sam: 'noun', thanks: 'noun' } },
	{ name: 'opening noun before thanks stays without a comma', typed: 'Management thanks everyone ', lexicon: { management: 'noun', thanks: 'noun' } },
	{ name: 'Hello World stays without a comma', typed: 'hello World is a program ', lexicon: { hello: 'interjection' } },
	{ name: 'Hey Jude before a verb stays without a comma', typed: 'hey Jude is a song ', lexicon: { hey: 'interjection', jude: 'noun' } },
	{ name: 'Hey Jude before Title Case stays without a comma', typed: 'hey Jude Band played ', lexicon: { hey: 'interjection', jude: 'noun', band: 'noun' } },
	{ name: 'a greeting in a heading stays without a comma', typed: '# hi Sam how are you ', lexicon: { hi: 'interjection', sam: 'noun' } },
	{ name: 'Welcome Home stays without a comma', typed: 'welcome Home everyone ', lexicon: { welcome: 'adjective', home: 'noun' } },
	{ name: 'Good Luck Charms stays without a comma', typed: 'good Luck Charms are popular ', lexicon: { good: 'adjective', luck: 'noun', charms: 'noun' } },
	{ name: 'a name ending the line stays without a comma', typed: 'thanks John\n', lexicon: { thanks: 'noun', john: 'noun' } },
	// Clause commas before and, or, so, yet and for (SWA-103)
	{ name: 'a comma before and', typed: 'I finished the draft and I sent it to Sam ', lexicon: { finished: 'verb', draft: 'noun', sent: 'verb', sam: 'noun' } },
	{ name: 'a comma before or', typed: 'We can leave now or we can wait until tomorrow ', lexicon: { can: 'verb', leave: 'verb', or: 'conjunction', wait: 'verb', until: 'preposition' } },
	{ name: 'a comma before so', typed: 'It was late so we left ', lexicon: { late: 'adjective', so: 'conjunction', left: 'verb' } },
	{ name: 'a comma before yet', typed: 'It is small yet it is fast ', lexicon: { small: 'adjective', yet: 'conjunction', fast: 'adjective' } },
	{ name: 'a comma before for', typed: 'He stayed home for he was ill ', lexicon: { he: 'pronoun', stayed: 'verb', home: 'noun', ill: 'adjective' } },
	{ name: 'no comma in short clauses with and', typed: 'I tried and we left ', lexicon: { left: 'verb' } },
	{ name: 'no comma in list with and', typed: 'I bought apples and pears ', lexicon: { bought: 'verb', apples: 'noun', pears: 'noun' } },
	{ name: 'no comma in compound predicate with and', typed: 'I went home and slept ', lexicon: { went: 'verb', home: 'noun', slept: 'verb' } },
	{ name: 'no comma in relative clause after and', typed: 'I visited the museum and the park that opened yesterday ', lexicon: { visited: 'verb', museum: 'noun', park: 'noun', opened: 'verb', yesterday: 'noun' } },
	{ name: 'no comma in short clauses with or', typed: 'We can stay or we can go ', lexicon: { can: 'verb', stay: 'verb', or: 'conjunction', go: 'verb' } },
	{ name: 'no comma in so that', typed: 'I left early so that I could catch the train ', lexicon: { left: 'verb', early: 'adverb', so: 'conjunction', could: 'verb', catch: 'verb', train: 'noun' } },
	{ name: 'no comma in not yet', typed: 'It is not yet ready ', lexicon: { yet: 'conjunction', ready: 'adjective' } },
	{ name: 'no comma before for as preposition', typed: 'I waited for the bus to arrive ', lexicon: { waited: 'verb', bus: 'noun', arrive: 'verb' } },
	{ name: 'no comma before for with object pronoun', typed: 'I bought it for you today ', lexicon: { bought: 'verb' } },
	{ name: 'no comma before for with relative clause', typed: 'I am looking for a job that pays well ', lexicon: { am: 'verb', looking: 'verb', job: 'noun', pays: 'verb' } },
	{
		name: 'clause-comma-and off',
		typed: 'I finished the draft and I sent it to Sam ',
		lexicon: { finished: 'verb', draft: 'noun', sent: 'verb', sam: 'noun' },
		disabled: ['clause-comma-and']
	},
	{
		name: 'a comma before and with a noun-phrase subject',
		typed: 'The meeting ran long and the team missed the train ',
		lexicon: { meeting: 'noun', ran: 'verb', long: 'adverb', team: 'noun', missed: 'verb', train: 'noun' }
	},
	{
		name: 'no comma before and with a reduced relative clause',
		typed: 'I finally read the book and the article you sent ',
		lexicon: { read: 'verb', book: 'noun', article: 'noun', you: 'pronoun', sent: 'verb' }
	},
	{
		name: 'no comma before for with a participle after the noun',
		typed: 'We set up a small fund for the families affected by the fire ',
		lexicon: { set: 'verb', up: 'adverb', small: 'adjective', fund: 'noun', families: 'noun', affected: 'verb', by: 'preposition', fire: 'noun' }
	},
	{
		name: 'no comma before for with a participle before in',
		typed: 'She donated her old books for the children enrolled in the program ',
		lexicon: { she: 'pronoun', donated: 'verb', her: 'determiner', books: 'noun', children: 'noun', enrolled: 'verb', program: 'noun' }
	},
	{
		name: 'no comma before or with a participle before online',
		typed: 'You can pay by card at the front desk or the forms provided online ',
		lexicon: { can: 'verb', pay: 'verb', by: 'preposition', card: 'noun', at: 'preposition', front: 'adjective', desk: 'noun', or: 'conjunction', forms: 'noun', provided: 'verb', online: 'adjective' }
	},
	{
		name: 'no comma before and with a participle before to',
		typed: 'I read the whole long email and the report attached to it was useful ',
		lexicon: { read: 'verb', long: 'adjective', email: 'noun', attached: 'verb', useful: 'adjective' }
	},
	{
		name: 'no comma in so with a modal',
		typed: 'I wrote the report quickly so I could leave early ',
		lexicon: { wrote: 'verb', quickly: 'adverb', so: 'conjunction', could: 'verb', leave: 'verb' }
	},
	{
		name: 'no comma before or with to, an adverb and a verb',
		typed: 'I do not need an account or an internet connection to quickly get started ',
		lexicon: { do: 'verb', need: 'verb', an: 'determiner', account: 'noun', or: 'conjunction', internet: 'noun', connection: 'noun', quickly: 'adverb', get: 'verb', started: 'verb' }
	},
	{
		name: 'no comma before for with a reduced relative clause',
		typed: 'I voted for the plan we discussed ',
		lexicon: { voted: 'verb', plan: 'noun', we: 'pronoun', discussed: 'verb' }
	}
];

/** Ranges shown as being checked at a boundary. */
const CHECKED_CASES: readonly { text: string; boundary: number }[] = [
	{ text: 'so i dont ', boundary: 9 },
	{ text: 'hello there\n', boundary: 11 },
	{ text: 'see `code` ', boundary: 10 },
	{ text: 'https://x.y/dont ', boundary: 16 },
	{ text: '\n', boundary: 0 },
	{ text: 'a\n\n', boundary: 2 },
	// The word inside closing emphasis markers (#899)
	{ text: 'so *dont* ', boundary: 9 },
	{ text: '_i dont_ ', boundary: 8 },
	{ text: 'snake_case_ ', boundary: 11 }
];

/** Whole texts checked at once. */
const FINDINGS_CASES: readonly { name: string; text: string }[] = [
	{ name: 'a paragraph', text: 'so i dont know. its really odd\n' },
	{
		name: 'code and a list',
		text: '# notes\n\n- buy milk\n\n```\ndont i\n```\n\nthis is the end of it\n'
	}
];

/**
 * The `text-mechanics` domain: the checks, the lexicon, and the scenarios with what they leave
 * (times are not involved).
 */
export function textMechanicsContracts(): Record<string, unknown> {
	return {
		'manifest.json': {
			domain: 'text-mechanics',
			formatVersion: 1,
			description: 'Text mechanics checks (punctuation, casing, apostrophes, spelling) as typing scenarios over Markdown source, with a fixed lexicon in place of a tagger.',
			checks: TEXT_MECHANICS_CHECKS.map(({ id, title }) => ({ id, title })),
			lexicon: TEXT_MECHANICS_LEXICON,
			files: ['typing.json', 'checked-ranges.json', 'findings.json']
		},
		'typing.json': TEXT_MECHANICS_SCENARIOS.map((scenario) => ({
			...scenario,
			expect: runTextMechanicsScenario(scenario)
		})),
		'checked-ranges.json': CHECKED_CASES.map((c) => ({
			...c,
			expect: textMechanicsCheckedRange(c.text, c.boundary)
		})),
		'findings.json': FINDINGS_CASES.map((c) => ({
			...c,
			expect: textMechanicsFindings(c.text, {
				tagger: lexiconTagger(TEXT_MECHANICS_LEXICON)
			}).map(({ from, to, replacement, checks }) => ({
				from,
				to,
				replacement,
				checks
			}))
		}))
	};
}
