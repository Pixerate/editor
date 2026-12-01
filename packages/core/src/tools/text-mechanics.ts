/**
 * Text mechanics (#892): the small, certain fixes a writer expects as they type, as checks over
 * Markdown source. Capital I, missing apostrophes, sentence capitals, a full stop or question
 * mark at the end of a finished line, `OK`, a comma before a "but" that starts a clause, and
 * spelling from a checker the host supplies. Swash's writing partner fixes these as you type,
 * and agents can check and fix a whole text (`createTextMechanicsToolProvider`).
 *
 * The checks are deterministic and run per word boundary, fast enough for every keystroke
 * (`textMechanicsEditsAt`), or over a whole text (`textMechanicsFindings`). Words that are also
 * real words (`its`, `id`, `ill`) and the comma before "but" need a word-class tagger, which the
 * host supplies (`NLTagger` in Swift); without one those fixes are skipped. Positions are UTF-16
 * offsets, as JavaScript strings and `NSString` count them. The Swift port in PixerateMarkdown
 * reproduces the recorded typing scenarios exactly (`textMechanicsContracts`).
 */
import { markdownProseMap, type MarkdownProseMap } from './markdown-prose.js';

/** One kind of fix, with its own switch and its own learning. */
export type TextMechanicsCheckId =
	| 'pronoun-i'
	| 'contractions'
	| 'sentence-case'
	| 'terminal-punctuation'
	| 'capitals'
	| 'clause-comma'
	| 'opening-comma'
	| 'greeting-comma'
	| 'clause-comma-and'
	| 'clause-comma-or'
	| 'clause-comma-so'
	| 'clause-comma-yet'
	| 'clause-comma-for'
	| 'spelling'
	| 'curly-quotes'
	| 'dashes'
	| 'ellipses';

export const TEXT_MECHANICS_CHECKS: readonly {
	id: TextMechanicsCheckId;
	title: string;
	description: string;
}[] = [
	{
		id: 'pronoun-i',
		title: 'Capital I',
		description: "`i` → `I`, `i'm` → `I'm`."
	},
	{
		id: 'contractions',
		title: 'Apostrophes',
		description: "Missing apostrophes: `dont` → `don't`; `its`, `id` and `ill` only when the tagger reads them as a contraction."
	},
	{
		id: 'sentence-case',
		title: 'Capitals at the start of sentences',
		description: 'A capital letter to start a sentence, a line, a heading or a paragraph.'
	},
	{
		id: 'terminal-punctuation',
		title: 'Full stops and question marks',
		description: 'A full stop or question mark at the end of a finished line of four or more words, in a paragraph.'
	},
	{ id: 'capitals', title: 'Capitals in OK', description: '`ok` → `OK`.' },
	{
		id: 'clause-comma',
		title: 'Commas before “but”',
		description: 'A comma before "but" when it joins two clauses: "It works, but it is slow".'
	},
	{
		id: 'opening-comma',
		title: 'Commas after opening words and names',
		description: 'A comma after a sentence-opening interjection, conjunctive adverb, or direct address: "Yes, that\'s right", "However, we...", "Thanks, John".'
	},
	{
		id: 'greeting-comma',
		title: 'Commas in greetings',
		description: 'A comma after a greeting before a name: "Hi, Sam".'
	},
	{
		id: 'clause-comma-and',
		title: 'Commas before “and”',
		description: 'A comma before "and" when it joins two clauses: "I finished the draft, and I sent it to Sam".'
	},
	{
		id: 'clause-comma-or',
		title: 'Commas before “or”',
		description: 'A comma before "or" when it joins two clauses: "We can leave now, or we can wait until tomorrow".'
	},
	{
		id: 'clause-comma-so',
		title: 'Commas before “so”',
		description: 'A comma before "so" when it joins two clauses: "It was late, so we left".'
	},
	{
		id: 'clause-comma-yet',
		title: 'Commas before “yet”',
		description: 'A comma before "yet" when it joins two clauses: "It is small, yet it is fast".'
	},
	{
		id: 'clause-comma-for',
		title: 'Commas before “for”',
		description: 'A comma before "for" when it joins two clauses: "He stayed home, for he was ill".'
	},
	{
		id: 'spelling',
		title: 'Spelling',
		description: "Misspellings, as the host's spell checker corrects them."
	},
	{
		id: 'curly-quotes',
		title: 'Curly quotes',
		description: "Straight quotes and apostrophes become curly in prose: `\"done\"` → `“done”`, `don't` → `don’t`. Off unless turned on."
	},
	{
		id: 'dashes',
		title: 'Dashes',
		description: 'Dashes in prose: a spaced `--` becomes an en dash (word – word), `--` between words and `---` an em dash (word—word); never a `--flag`. Off unless turned on.'
	},
	{
		id: 'ellipses',
		title: 'Ellipses',
		description: '`...` becomes an ellipsis (…) in prose. Off unless turned on.'
	}
];

/** Checks that run only when the host turns them on (`enabled`): typography changes what a Markdown source holds. */
export const TEXT_MECHANICS_OFF_BY_DEFAULT: ReadonlySet<TextMechanicsCheckId> = new Set(['curly-quotes', 'dashes', 'ellipses']);

/** Chat shorthand the spell checker leaves alone in the `chat` profile. */
export const TEXT_MECHANICS_CHAT_WORDS: ReadonlySet<string> = new Set([
	'ok', 'okay', 'kk', 'lol', 'lmao', 'rofl', 'haha', 'hehe', 'omg', 'wtf', 'brb', 'btw', 'idk', 'ikr',
	'imo', 'imho', 'tbh', 'ngl', 'smh', 'nvm', 'pls', 'plz', 'thx', 'ty', 'tysm', 'yw', 'np', 'jk', 'fyi',
	'afaik', 'iirc', 'fwiw', 'tldr', 'icymi', 'irl', 'lgtm', 'sgtm', 'ack', 'nack', 'wip', 'eta', 'eod',
	'eow', 'ooo', 'pto', 'wfh', 'afk', 'asap', 'atm', 'rn', 'cya', 'ttyl', 'gtg', 'dm', 'dms', 'pr', 'prs',
	'yeah', 'yea', 'yep', 'yup', 'nope', 'nah', 'meh', 'hmm', 'oof', 'yay', 'tho', 'thru', 'cuz', 'cos',
	'gonna', 'wanna', 'gotta', 'kinda', 'sorta', 'dunno', 'lemme', 'gimme', 'prolly', 'probs', 'obv', 'def',
	'tmrw', 'ppl', 'msg', 'msgs', 'sec', 'mins', 'hrs', 'grats', 'congrats'
]);

/** Word classes the checks ask a tagger for. */
export type TextMechanicsWordClass = 'noun' | 'verb' | 'adjective' | 'adverb' | 'pronoun' | 'determiner' | 'preposition' | 'conjunction' | 'interjection' | 'other';

/** The words of `text` with their classes (UTF-16 ranges), punctuation and spaces left out. */
export type TextMechanicsTagger = (text: string) => { from: number; to: number; tag: TextMechanicsWordClass }[];

/** A spelling correction for the misspelt `word` at `from` in `text`, or nothing. */
export type TextMechanicsSpelling = (word: string, from: number, text: string) => string | null | undefined;

export interface TextMechanicsOptions {
	/** `chat` is a light touch for chat (Slack): no sentence capitals, full stops, `OK` or commas. Default `prose`. */
	profile?: 'prose' | 'chat';
	/** Which checks run (default: all but `TEXT_MECHANICS_OFF_BY_DEFAULT`; `spelling` only with `spelling`). */
	enabled?: (check: TextMechanicsCheckId) => boolean;
	/** For a newline boundary: whether Enter was pressed at the end of its line (not to split one). Default: what follows the newline decides. */
	enterEndedLine?: boolean;
	spelling?: TextMechanicsSpelling;
	tagger?: TextMechanicsTagger;
	/** The prose map of the text, when the host already has one (default: `markdownProseMap(text)`). */
	prose?: MarkdownProseMap;
}

/** A fix: replace `from..to` with `replacement`. */
export interface TextMechanicsEdit {
	from: number;
	to: number;
	replacement: string;
	/** The checks it applies (a word can get an apostrophe and a capital at once). */
	checks: TextMechanicsCheckId[];
}

const NEWLINE = 0x0a;

/** Characters that end a word: space, tab and sentence punctuation. */
export function isTextMechanicsBoundary(c: number): boolean {
	return c === 0x20 || c === 0x09 || c === 0x2c || c === 0x2e || c === 0x3f || c === 0x21 || c === 0x3b || c === 0x3a;
}

const LETTER = /^[\p{L}\p{M}]$/u;

/** Letters and apostrophes (`'` and `’`). */
export function isTextMechanicsWordCharacter(c: number): boolean {
	if (c === 0x27 || c === 0x2019) return true;
	if (c >= 0xd800 && c <= 0xdfff) return false;
	return LETTER.test(String.fromCharCode(c));
}

const hasUpper = (s: string) => Array.from(s).some((ch) => ch !== ch.toLowerCase() && ch === ch.toUpperCase());
const capitalise = (s: string) => {
	const chars = Array.from(s);
	return chars.length ? chars[0].toUpperCase() + chars.slice(1).join('') : s;
};

/** Missing apostrophes. Words that are also real words without one (its, well, were, ill, id, wont, lets, shell, hell, wed) aren't here. */
export const TEXT_MECHANICS_CONTRACTIONS: Readonly<Record<string, string>> = {
	dont: "don't",
	doesnt: "doesn't",
	didnt: "didn't",
	cant: "can't",
	couldnt: "couldn't",
	shouldnt: "shouldn't",
	wouldnt: "wouldn't",
	isnt: "isn't",
	arent: "aren't",
	wasnt: "wasn't",
	werent: "weren't",
	havent: "haven't",
	hasnt: "hasn't",
	hadnt: "hadn't",
	mustnt: "mustn't",
	neednt: "needn't",
	youre: "you're",
	theyre: "they're",
	youve: "you've",
	theyve: "they've",
	weve: "we've",
	youll: "you'll",
	theyll: "they'll",
	youd: "you'd",
	theyd: "they'd",
	thats: "that's",
	whats: "what's",
	theres: "there's",
	heres: "here's",
	wheres: "where's",
	whos: "who's",
	hes: "he's",
	shes: "she's",
	aint: "ain't",
	im: "I'm",
	ive: "I've"
};

const PRONOUN_FORMS: Readonly<Record<string, string>> = {
	i: 'I',
	"i'm": "I'm",
	"i've": "I've",
	"i'd": "I'd",
	"i'll": "I'll",
	'i’m': 'I’m',
	'i’ve': 'I’ve',
	'i’d': 'I’d',
	'i’ll': 'I’ll'
};

/** Words always written in capitals. Only lowercase spellings are changed (`Ok` might be a name). */
export const TEXT_MECHANICS_CAPITALS: Readonly<Record<string, string>> = {
	ok: 'OK'
};

const PRONOUN_CONTRACTIONS: Readonly<Record<string, string>> = {
	id: "I'd",
	Id: "I'd",
	ill: "I'll",
	Ill: "I'll"
};

const ITS_BLOCKING_PREVIOUS = new Set(['in', 'of', 'with', 'for', 'from', 'by', 'at', 'on', 'into', 'has', 'have', 'had']);
const ITS_PREDICATE_WORDS = new Set(['ok', 'okay', 'much', 'too', 'very', 'quite', 'enough']);
const ITS_PREDICATE_FOLLOWERS = new Set(['preposition', 'conjunction', 'pronoun', 'determiner', 'verb', 'adverb']);

const CLAUSE_CONNECTORS = new Set([
	'and', 'but', 'or', 'yet', 'if', 'when', 'while', 'once', 'since', 'because', 'though', 'although',
	'unless', 'until', 'where', 'whether', 'that', 'then', 'now', 'think', 'know', 'hope', 'guess', 'bet',
	'say', 'said', 'sure'
]);

const ILL_COLLOCATIONS = new Set([
	'will', 'health', 'effect', 'effects', 'intent', 'intentions', 'temper', 'humor', 'humour',
	'fortune', 'luck', 'fate', 'repute', 'fame', 'wind', 'omen', 'feeling', 'feelings', 'treatment',
	'use', 'ease', 'at', 'equipped', 'advised', 'suited', 'conceived', 'fated', 'informed',
	'prepared', 'timed', 'defined', 'gotten', 'bred', 'mannered', 'natured', 'starred'
]);

const BARE_INFINITIVE_ED_EXCEPTIONS = new Set(['need', 'feed', 'seed', 'heed', 'bleed', 'breed', 'speed', 'shed', 'shred', 'tread', 'spread', 'embed']);
const BARE_INFINITIVE_ING_EXCEPTIONS = new Set(['bring', 'sing', 'ring', 'swing', 'cling', 'fling', 'sting', 'string', 'wring', 'ping']);
const ID_FOLLOWING_WORDS = new Set(['like', 'rather', 'still', 'just', 'prefer', 'love', 'hate', 'want', 'need', 'hope', 'wish']);
const ID_EXCLUDED_FOLLOWERS = new Set(['is', 'was', 'are', 'were', 'has', 'does', 'goes']);

const EXCEPT_BEFORE_BUT = new Set(['nothing', 'anything', 'everything', 'all', 'none', 'nobody', 'anyone', 'everyone', 'no', 'any', 'every', 'last', 'next', 'not', 'only']);

const ABBREVIATIONS = new Set(['e.g', 'i.e', 'etc', 'vs', 'cf', 'approx', 'mr', 'mrs', 'ms', 'dr', 'st', 'no', 'fig', 'ca', 'al']);

const AUXILIARY_WORDS = new Set([
	'is', 'are', 'am', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
	'may', 'might', 'have', 'has', 'had', "isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't",
	"can't", "won't", "wouldn't", "shouldn't", "couldn't", "haven't", "hasn't", "hadn't"
]);
const CONTRACTED_WH_WORDS = new Set(["who's", "what's", "when's", "where's", "why's", "how's", "which's"]);
const HOW_MODIFIERS = new Set(['many', 'much', 'long', 'often', 'far', 'old', 'soon', 'well', 'come', 'about']);
const NOMINAL_SUBJECT_PRONOUNS = new Set([
	'i', 'you', 'we', 'they', 'he', 'she', 'it',
	"i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
	"we're", "we've", "we'll", "we'd", "they're", "they've", "they'll", "they'd",
	"he's", "he'll", "he'd", "she's", "she'll", "she'd", "it's", "it'll", "it'd"
]);

/** What the checks read: the text and where its prose is. */
interface Source {
	text: string;
	map: MarkdownProseMap;
	chat?: boolean;
}

const blockAt = (map: MarkdownProseMap, at: number) => map.blocks.find((b) => b.from <= at && at < Math.max(b.to, b.from + 1));
const proseAt = (map: MarkdownProseMap, at: number) => map.prose.find((r) => r.from <= at && at < r.to);

/**
 * The word at `from..to` is ordinary text in a paragraph, heading or list item: not in code,
 * math, HTML, an address, front matter or a table, and not part of a URL, path, email,
 * mention or tag.
 */
function isProse({ text, map, chat }: Source, from: number, to: number): boolean {
	if (!proseAt(map, from)) return false;
	let tokenStart = from;
	while (tokenStart > 0) {
		const c = text.charCodeAt(tokenStart - 1);
		if (c === 0x20 || c === 0x09 || c === NEWLINE) break;
		tokenStart--;
	}
	// Emphasis opening the token (`_word`, `**word`) isn't part of it (#899)
	while (tokenStart < from && isEmphasisDelimiter(text.charCodeAt(tokenStart))) tokenStart++;
	const token = text.slice(tokenStart, to);
	if (/[/@#\\:_]/.test(token)) return false;
	if (chat && /[<>]/.test(token)) return false; // Slack's <@user>, <#channel>, <!here>, <url|label>
	if (token.slice(0, token.length - (to - from)).includes('.')) return false; // file.name, e.g.word
	return true;
}

const isEmphasisDelimiter = (c: number) => c === 0x2a || c === 0x5f || c === 0x7e;

/**
 * Where the word a boundary ends stops (#899): before the closing emphasis markers right before
 * the boundary (`*dont*`, `_know_`, `~cant~`, `**dont**`), when the same markers open a token
 * earlier on the line; otherwise the boundary itself. Up to three markers, and only after a
 * letter, so `snake_case_` and a lone `**` are left as they are. Text only, so the Swift port
 * finds the same word whatever its parser makes of the markers.
 */
export function textMechanicsWordEnd(text: string, boundary: number): number {
	let end = boundary;
	while (end > 0 && boundary - end < 3 && isEmphasisDelimiter(text.charCodeAt(end - 1))) end--;
	if (end === boundary || end === 0 || !isTextMechanicsWordCharacter(text.charCodeAt(end - 1))) return boundary;
	const opener = Array.from(text.slice(end, boundary)).reverse().join('');
	let start = end;
	while (start > 0 && isTextMechanicsWordCharacter(text.charCodeAt(start - 1))) start--;
	for (let at = start - opener.length; at >= 0; at--) {
		if (text.charCodeAt(at) === NEWLINE) break;
		if (text.slice(at, at + opener.length) !== opener) continue;
		const before = at > 0 ? text.charCodeAt(at - 1) : NEWLINE;
		const after = text.charCodeAt(at + opener.length);
		const opens = before === NEWLINE || before === 0x20 || before === 0x09 || before === 0x28 || before === 0x22 || before === 0x201c;
		if (opens && after !== 0x20 && after !== 0x09 && after !== NEWLINE && !isEmphasisDelimiter(after)) return end;
	}
	return boundary;
}

/**
 * Markdown still being typed that the parser can't see as code, math, a link or front matter
 * until it's closed: an odd number of backticks or dollar signs earlier on the line, a table row
 * (a line starting with `|`, before its delimiter row exists), a link reference definition, a
 * link or image address not yet closed with `)`, or front matter not yet closed with `---`.
 */
function insideUnclosedSpan(text: string, before: number): boolean {
	let backticks = 0;
	let dollars = 0;
	let i = before;
	for (; i > 0; i--) {
		const c = text.charCodeAt(i - 1);
		if (c === NEWLINE) break;
		if (c === 0x60) backticks++;
		if (c === 0x24 && (i < 2 || text.charCodeAt(i - 2) !== 0x5c)) dollars++;
	}
	if (backticks % 2 === 1 || dollars % 2 === 1) return true;
	const linePrefix = text.slice(i, before);
	if (/^[ \t]*\|/.test(linePrefix)) return true;
	if (/^ {0,3}\[[^[\]]+\]:/.test(linePrefix)) return true;
	if (insideUnclosedLinkDestination(linePrefix)) return true;
	return insideUnclosedFrontMatter(text, before);
}

/** A `](` on the line with no matching `)` yet. */
function insideUnclosedLinkDestination(linePrefix: string): boolean {
	let inCode = false;
	let depth = 0;
	for (let i = 0; i < linePrefix.length; i++) {
		const c = linePrefix.charCodeAt(i);
		if (c === 0x5c) {
			i++;
			continue;
		}
		if (c === 0x60) {
			inCode = !inCode;
			continue;
		}
		if (inCode) continue;
		if (depth === 0 && c === 0x5d && linePrefix.charCodeAt(i + 1) === 0x28) {
			depth = 1;
			i++;
		} else if (depth > 0) {
			if (c === 0x28) depth++;
			else if (c === 0x29) depth--;
		}
	}
	return depth > 0;
}

/** Front matter at the start of the text whose `key:` lines have begun and whose closing `---` hasn't been typed. */
function insideUnclosedFrontMatter(text: string, before: number): boolean {
	const first = text.startsWith('---\n') ? 4 : text.startsWith('---\r\n') ? 5 : -1;
	if (first < 0 || before < first) return false;
	let end = Math.min(text.length, before + 1);
	while (end < text.length && text.charCodeAt(end - 1) !== NEWLINE) end++;
	const lines = text.slice(first, end).split('\n');
	if (!/^[A-Za-z0-9_-]+[ \t]*:/.test(lines[0] ?? '')) return false;
	return !lines.slice(1).some((line) => line.trim() === '---' || line.trim() === '...');
}

/** Only opening markup (and spaces) between `from` and `to`. */
const onlyOpeningMarkup = (text: string, from: number, to: number) => {
	if (from > to) return false;
	for (let i = from; i < to; i++) {
		const c = text.charCodeAt(i);
		if (!(c === 0x20 || c === 0x2a || c === 0x5f || c === 0x7e || c === 0x22 || c === 0x201c || c === 0x28)) return false;
	}
	return true;
};

/**
 * The word at `start` begins a sentence: it's the first word of its paragraph or heading, starts
 * a line (an editor that shows each line on its own reads a line as a sentence), or follows `.`,
 * `?` or `!` (not an abbreviation, ellipsis, decimal or initial).
 */
function startsSentence({ text, map }: Source, start: number): boolean {
	const block = blockAt(map, start);
	if (!block || (block.kind !== 'paragraph' && block.kind !== 'heading')) return false;
	const run = proseAt(map, start);
	if (block.firstText >= 0 && run && run.from <= block.firstText && onlyOpeningMarkup(text, block.firstText, start)) return true;
	// Back over spaces and opening markup to the end of the previous sentence
	let i = start;
	while (i > 0) {
		const c = text.charCodeAt(i - 1);
		if (c === 0x20 || c === 0x2a || c === 0x5f || c === 0x7e || c === 0x5b || c === 0x28 || c === 0x22 || c === 0x201c) i--;
		else break;
	}
	if (i <= 0) return false;
	if (text.charCodeAt(i - 1) === NEWLINE) return true;
	if (i >= start) return false;
	const end = text.charCodeAt(i - 1);
	// Closing quotes and brackets after the stop: "Done." or (done.)
	let stop = i - 1;
	if ((end === 0x22 || end === 0x201d || end === 0x29) && stop > 0) stop--;
	const mark = text.charCodeAt(stop);
	if (mark === 0x3f || mark === 0x21) return true;
	if (mark !== 0x2e) return false;
	if (stop > 0) {
		const before = text.charCodeAt(stop - 1);
		if (before === 0x2e) return false; // ellipsis
		if (before >= 0x30 && before <= 0x39) return false; // a decimal
	}
	let wordStart = stop;
	while (wordStart > 0 && (isTextMechanicsWordCharacter(text.charCodeAt(wordStart - 1)) || text.charCodeAt(wordStart - 1) === 0x2e)) wordStart--;
	const previous = text.slice(wordStart, stop).toLowerCase();
	if (ABBREVIATIONS.has(previous)) return false;
	if (Array.from(previous).length === 1) return false; // initials: J. Smith
	return true;
}

/** The word before the one at `start` when a single space separates them, and the line up to the end of `word`. */
function previousWord(text: string, start: number, word: string) {
	if (start < 2 || text.charCodeAt(start - 1) !== 0x20) return null;
	let from = start - 1;
	while (from > 0 && isTextMechanicsWordCharacter(text.charCodeAt(from - 1))) from--;
	const to = start - 1;
	if (to <= from) return null;
	let lineStart = from;
	while (lineStart > 0 && text.charCodeAt(lineStart - 1) !== NEWLINE) lineStart--;
	return {
		from,
		to,
		text: text.slice(from, to),
		line: text.slice(lineStart, start + word.length),
		offsetInLine: from - lineStart
	};
}

const tagAt = (tagger: TextMechanicsTagger, line: string, offset: number) => tagger(line).find((t) => t.from <= offset && offset < t.to)?.tag;

function itsReplacement(text: string): string | null {
	return text === 'its' ? "it's" : text === 'ITS' ? "IT'S" : text === 'Its' ? "It's" : null;
}

function isBlockedBeforeIts(text: string, itsFrom: number, itsText: string): boolean {
	const before = previousWord(text, itsFrom, itsText);
	return before ? ITS_BLOCKING_PREVIOUS.has(before.text.toLowerCase()) : false;
}

/** `its` before an adverb, determiner, non-3sg verb, pronoun, predicate word or confirmed predicative adjective is "it's". */
function itsBefore(source: Source, word: string, start: number, typed: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const wordLower = word.toLowerCase();
	const previous = previousWord(text, start, word);
	if (previous && previous.to - previous.from === 3 && previous.text.toLowerCase() === 'its' && isProse(source, previous.from, previous.to)) {
		if (!isBlockedBeforeIts(text, previous.from, previous.text)) {
			const tag = tagAt(tagger, previous.line, start - (previous.from - previous.offsetInLine));
			const isVerb = tag === 'verb' && !(wordLower.endsWith('s') && !wordLower.endsWith('ss'));
			const isImmediate =
				(tag !== undefined && (tag === 'adverb' || tag === 'determiner' || tag === 'pronoun' || isVerb)) ||
				ITS_PREDICATE_WORDS.has(wordLower) ||
				(typed === NEWLINE && tag === 'adjective' && wordLower !== 'own');
			if (isImmediate) {
				const fixed = itsReplacement(previous.text);
				if (fixed) return { from: previous.from, to: previous.to, replacement: fixed, checks: ['contractions'] };
			}
		}
		return null;
	}
	if (!previous || previous.text.toLowerCase() === 'own') return null;
	const itsWord = previousWord(text, previous.from, previous.text);
	if (!itsWord || itsWord.to - itsWord.from !== 3 || itsWord.text.toLowerCase() !== 'its' || !isProse(source, itsWord.from, itsWord.to)) return null;
	if (isBlockedBeforeIts(text, itsWord.from, itsWord.text)) return null;
	const adjTag = tagAt(tagger, previous.line, previous.offsetInLine);
	if (adjTag !== 'adjective') return null;
	const wordTag = tagAt(tagger, previous.line, start - (previous.from - previous.offsetInLine));
	const confirmsPredicative =
		(wordTag !== undefined && ITS_PREDICATE_FOLLOWERS.has(wordTag)) ||
		wordLower === 'to' ||
		word.includes("'") ||
		word.includes('’') ||
		Boolean(TEXT_MECHANICS_CONTRACTIONS[wordLower] || PRONOUN_FORMS[wordLower]);
	if (!confirmsPredicative) return null;
	const fixed = itsReplacement(itsWord.text);
	return fixed ? { from: itsWord.from, to: itsWord.to, replacement: fixed, checks: ['contractions'] } : null;
}

function isSubjectPosition(source: Source, from: number): boolean {
	if (startsSentence(source, from)) return true;
	const { text } = source;
	let i = from;
	while (i > 0 && (text.charCodeAt(i - 1) === 0x20 || text.charCodeAt(i - 1) === 0x09)) i--;
	if (i > 0) {
		const c = text.charCodeAt(i - 1);
		if (c === 0x2c || c === 0x3b || c === 0x2014 || c === 0x2013) return true;
	}
	if (from >= 2 && text.charCodeAt(from - 1) === 0x20) {
		let wordStart = from - 1;
		while (wordStart > 0 && isTextMechanicsWordCharacter(text.charCodeAt(wordStart - 1))) wordStart--;
		if (wordStart < from - 1 && CLAUSE_CONNECTORS.has(text.slice(wordStart, from - 1).toLowerCase())) return true;
	}
	return false;
}

function isBareInfinitive(wordLower: string, wordTag: TextMechanicsWordClass | undefined, probeTag: TextMechanicsWordClass | undefined): boolean {
	if (wordLower.endsWith('s') && !wordLower.endsWith('ss')) return false;
	if (wordLower.endsWith('ed') && !BARE_INFINITIVE_ED_EXCEPTIONS.has(wordLower)) return false;
	if (wordLower.endsWith('ing') && !BARE_INFINITIVE_ING_EXCEPTIONS.has(wordLower)) return false;
	return wordTag === 'verb' || probeTag === 'verb';
}

/** `id` and `ill` in subject position before a compatible verb/adverb become `I'd` and `I'll`. */
function pronounContractionBefore(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const previous = previousWord(source.text, start, word);
	const fixed = previous ? PRONOUN_CONTRACTIONS[previous.text] : undefined;
	if (!previous || !fixed || !isProse(source, previous.from, previous.to)) return null;
	if (!isSubjectPosition(source, previous.from)) return null;
	const wordLower = word.toLowerCase();
	const prevLower = previous.text.toLowerCase();
	const wordTag = tagAt(tagger, previous.line, start - (previous.from - previous.offsetInLine));
	if (prevLower === 'ill') {
		if (ILL_COLLOCATIONS.has(wordLower)) return null;
		const probeTag = tagAt(tagger, `I will ${word}`, 7);
		if (!isBareInfinitive(wordLower, wordTag, probeTag)) return null;
	} else {
		if (ID_EXCLUDED_FOLLOWERS.has(wordLower)) return null;
		const prevTag = tagAt(tagger, previous.line, previous.offsetInLine);
		const probeTag = tagAt(tagger, `I would ${word}`, 8);
		const validFollower =
			ID_FOLLOWING_WORDS.has(wordLower) ||
			wordTag === 'verb' ||
			wordTag === 'adverb' ||
			probeTag === 'verb' ||
			probeTag === 'adverb' ||
			prevTag === 'pronoun' ||
			prevTag === 'verb';
		if (!validFollower) return null;
	}
	return {
		from: previous.from,
		to: previous.to,
		replacement: fixed,
		checks: ['contractions']
	};
}

const CLAUSE_CONJUNCTION_CHECKS: Readonly<Record<string, TextMechanicsCheckId>> = {
	and: 'clause-comma-and',
	or: 'clause-comma-or',
	so: 'clause-comma-so',
	yet: 'clause-comma-yet',
	for: 'clause-comma-for'
};
const COORDINATING_CONJUNCTIONS = new Set(['and', 'or', 'but', 'so', 'yet', 'for']);
const OBJECT_PRONOUNS = new Set(['me', 'him', 'her', 'us', 'them', 'whom']);
const RELATIVE_PRONOUNS = new Set(['that', 'which', 'who', 'whom', 'whose']);
const SUBJECT_CONTRACTIONS = new Set([
	"i'm", "i've", "i'd", "i'll", "it's", "it'd", "it'll", "we're", "we've", "we'd", "we'll",
	"you're", "you've", "you'd", "you'll", "they're", "they've", "they'd", "they'll",
	"he's", "he'd", "he'll", "she's", "she'd", "she'll", "that's", "there's", "here's"
]);
const SO_EXCLUDED_BEFORE = new Set(['and', 'or', 'but', 'so', 'yet', 'for', 'even', 'just', 'more', 'less', 'all', 'ever']);
const SO_EXCLUDED_AFTER = new Set(['that', 'much', 'many', 'few', 'little', 'such']);
const YET_EXCLUDED_BEFORE = new Set(['and', 'or', 'but', 'so', 'yet', 'for', 'not', 'as', 'just']);
const FOR_EXCLUDED_BEFORE = new Set([
	'and', 'or', 'but', 'so', 'yet', 'for',
	'wait', 'waited', 'waiting', 'look', 'looked', 'looking', 'ask', 'asked', 'asking',
	'hope', 'hoped', 'hoping', 'pay', 'paid', 'paying', 'search', 'searched', 'searching',
	'care', 'cared', 'caring', 'thank', 'thanked', 'thanking', 'apologize', 'apologized',
	'sorry', 'ready', 'good', 'bad', 'hard', 'easy', 'late', 'early', 'time', 'reason', 'need', 'plan', 'room', 'space'
]);

function isClauseBreak(c: number): boolean {
	return c === NEWLINE || c === 0x2e || c === 0x3f || c === 0x21 || c === 0x3b || c === 0x3a || c === 0x2c;
}

/**
 * `and`, `or`, `so`, `yet` and `for` (as a conjunction) take a comma when the clause before has
 * a verb and at least two words, and the words after start a new clause (a subject pronoun or
 * determiner followed by a verb). `and` and `or` leave short clauses (under five words each) alone.
 */
function commaBeforeConjunction(
	source: Source,
	start: number,
	word: string,
	tagger: TextMechanicsTagger,
	on: (c: TextMechanicsCheckId) => boolean
): TextMechanicsEdit | null {
	const { text } = source;
	const end = start + word.length;
	let pos = start;
	let conj: { from: number; to: number; text: string; lower: string } | null = null;
	while (pos > 0) {
		while (pos > 0 && (text.charCodeAt(pos - 1) === 0x20 || text.charCodeAt(pos - 1) === 0x09)) pos--;
		if (pos === 0 || isClauseBreak(text.charCodeAt(pos - 1))) break;
		let wStart = pos;
		while (wStart > 0 && isTextMechanicsWordCharacter(text.charCodeAt(wStart - 1))) wStart--;
		if (wStart === pos) break;
		const wText = text.slice(wStart, pos);
		const wLower = wText.toLowerCase();
		if (wLower === 'but') break;
		if (wLower in CLAUSE_CONJUNCTION_CHECKS) {
			if (pos < start && text.charCodeAt(pos) === 0x20) {
				conj = { from: wStart, to: pos, text: wText, lower: wLower };
			}
			break;
		}
		pos = wStart;
	}
	if (!conj || !isProse(source, conj.from, conj.to)) return null;
	const checkId = CLAUSE_CONJUNCTION_CHECKS[conj.lower];
	if (!on(checkId)) return null;
	const before = previousWord(text, conj.from, conj.text);
	if (!before) return null;
	const beforeLower = before.text.toLowerCase();
	if (conj.lower === 'so' && SO_EXCLUDED_BEFORE.has(beforeLower)) return null;
	if (conj.lower === 'yet' && YET_EXCLUDED_BEFORE.has(beforeLower)) return null;
	if (conj.lower === 'for' && FOR_EXCLUDED_BEFORE.has(beforeLower)) return null;
	if ((conj.lower === 'and' || conj.lower === 'or') && COORDINATING_CONJUNCTIONS.has(beforeLower)) return null;

	let clauseStart = before.from;
	while (clauseStart > 0 && !isClauseBreak(text.charCodeAt(clauseStart - 1))) clauseStart--;
	// Tag the whole line once: a tagger reads a clause on its own worse ("I sent" alone is a
	// determiner and a number to NLTagger), so each clause takes its words from the line's tags.
	let lineStart = clauseStart;
	while (lineStart > 0 && text.charCodeAt(lineStart - 1) !== NEWLINE) lineStart--;
	const lineTags = tagger(text.slice(lineStart, end));
	const wordsIn = (from: number, to: number) =>
		lineTags
			.filter((t) => t.from >= from - lineStart && t.to <= to - lineStart)
			.map((t) => ({ from: t.from + lineStart - from, to: t.to + lineStart - from, tag: t.tag }));
	const clause1 = wordsIn(clauseStart, before.to);
	if (clause1.length < 2 || !clause1.some((t) => t.tag === 'verb')) return null;

	const clause2Text = text.slice(conj.to + 1, end);
	const clause2 = wordsIn(conj.to + 1, end);
	if (clause2.length < 2) return null;
	const firstText = clause2Text.slice(clause2[0].from, clause2[0].to).toLowerCase().replace(/’/g, "'");
	const isSubjectContraction = SUBJECT_CONTRACTIONS.has(firstText);
	const startsWithSubject =
		(clause2[0].tag === 'pronoun' && !OBJECT_PRONOUNS.has(firstText)) ||
		clause2[0].tag === 'determiner' ||
		isSubjectContraction;
	if (!startsWithSubject) return null;
	if (conj.lower === 'so' && SO_EXCLUDED_AFTER.has(firstText)) return null;

	let firstVerbIndex = clause2.findIndex((t) => t.tag === 'verb');
	const contractedVerbOnly = firstVerbIndex === -1 && isSubjectContraction;
	if (contractedVerbOnly) firstVerbIndex = 0;
	if (firstVerbIndex === -1) return null;

	if (firstVerbIndex > 0) {
		const prevToken = clause2Text.slice(clause2[firstVerbIndex - 1].from, clause2[firstVerbIndex - 1].to).toLowerCase();
		if (conj.lower === 'for' && prevToken === 'to') return null;
		for (let i = 1; i < firstVerbIndex; i++) {
			const midText = clause2Text.slice(clause2[i].from, clause2[i].to).toLowerCase();
			if (RELATIVE_PRONOUNS.has(midText)) return null;
			// "the article you sent": a pronoun after a noun phrase starts a reduced relative clause, not a new subject
			if (clause2[0].tag === 'determiner' && clause2[i].tag === 'pronoun') return null;
			if (conj.lower === 'for' && clause2[0].tag === 'determiner' && clause2[i].tag === 'preposition') return null;
		}
	}

	const isVerbCompletion = contractedVerbOnly ? clause2.length === 2 : firstVerbIndex === clause2.length - 1;
	if (conj.lower === 'and' || conj.lower === 'or') {
		if (clause1.length < 5 && clause2.length < 5) return null;
		const shouldFire = clause1.length >= 5 ? isVerbCompletion : clause2.length === 5;
		if (!shouldFire) return null;
	} else if (!isVerbCompletion) {
		return null;
	}

	return {
		from: before.to,
		to: before.to,
		replacement: ',',
		checks: [checkId]
	};
}

/**
 * "but" starts a new clause when the word after it begins one (a pronoun, determiner,
 * preposition or adverb) and the clause before it has a verb and at least two words: a comma
 * goes before it. "small but mighty", "not red but blue" and "nothing but the truth" get none.
 */
function commaBeforeBut(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const but = previousWord(text, start, word);
	if (!but || but.text.toLowerCase() !== 'but' || word.toLowerCase() === 'also' || !isProse(source, but.from, but.to)) return null;
	const before = previousWord(text, but.from, but.text);
	if (!before || EXCEPT_BEFORE_BUT.has(before.text.toLowerCase())) return null;
	let clauseStart = before.from;
	while (clauseStart > 0) {
		const c = text.charCodeAt(clauseStart - 1);
		if (c === NEWLINE || c === 0x2e || c === 0x3f || c === 0x21 || c === 0x3b || c === 0x3a || c === 0x2c) break;
		clauseStart--;
	}
	const clause = tagger(text.slice(clauseStart, before.to));
	if (clause.length < 2 || !clause.some((t) => t.tag === 'verb')) return null;
	const tag = tagAt(tagger, but.line, but.offsetInLine + (but.to - but.from) + 1);
	if (!tag || !['pronoun', 'determiner', 'preposition', 'adverb'].includes(tag)) return null;
	return {
		from: before.to,
		to: before.to,
		replacement: ',',
		checks: ['clause-comma']
	};
}

const OPENING_SUBJECT_FOLLOWERS: ReadonlySet<string> = new Set([
	'i', "i'm", "i've", "i'll", "i'd", 'im', 'we', "we're", "we'll", "we'd", "we've",
	'you', "you're", "you'll", "you'd", "you've", 'he', "he's", "he'll", "he'd",
	'she', "she's", "she'll", "she'd", 'it', "it's", "it'll", "it'd", 'its',
	'they', "they're", "they'll", "they'd", "they've", 'that', "that's", 'thats',
	'this', 'there', "there's", 'theres'
]);

const WELL_FOLLOWERS: ReadonlySet<string> = new Set([
	...OPENING_SUBJECT_FOLLOWERS,
	'actually', 'yes', 'no', 'maybe', 'perhaps', 'probably', 'obviously', 'clearly',
	'frankly', 'honestly', "let's", 'lets', 'what', 'how', 'why', 'when', 'where',
	'who', 'if', 'then', 'so', 'thanks', 'thank'
]);

const NO_FOLLOWERS: ReadonlySet<string> = new Set([
	...OPENING_SUBJECT_FOLLOWERS,
	'thanks', 'thank', 'sorry', 'actually', 'really', 'of'
]);

const OH_EXCLUDED_FOLLOWERS: ReadonlySet<string> = new Set([
	'my', 'dear', 'god', 'gosh', 'boy', 'lord', 'hell', 'man'
]);

const OK_FOLLOWERS: ReadonlySet<string> = new Set([
	...OPENING_SUBJECT_FOLLOWERS,
	"let's", 'lets', 'sounds', 'got', 'fair', 'great', 'good', 'cool', 'fine',
	'sure', 'thanks', 'thank', 'then', 'now', 'well', 'here', 'wait'
]);

const SURE_FOLLOWERS: ReadonlySet<string> = new Set([
	...OPENING_SUBJECT_FOLLOWERS,
	"let's", 'lets', 'no', 'why', 'go', 'thanks', 'thank'
]);

const HOWEVER_DEGREE_WORDS: ReadonlySet<string> = new Set([
	'hard', 'much', 'many', 'long', 'far', 'fast', 'often', 'soon', 'well',
	'small', 'large', 'big', 'little', 'few', 'bad', 'badly', 'high', 'low',
	'early', 'late'
]);

const UNAMBIGUOUS_CONJUNCTIVE_ADVERBS: ReadonlySet<string> = new Set([
	'meanwhile', 'therefore', 'furthermore', 'moreover', 'nevertheless', 'nonetheless',
	'consequently', 'accordingly', 'additionally'
]);

const SENTENCE_ADVERBS_LY: ReadonlySet<string> = new Set([
	'unfortunately', 'fortunately', 'obviously', 'clearly', 'honestly', 'frankly',
	'thankfully', 'hopefully', 'surprisingly', 'interestingly', 'naturally'
]);

const OPENING_TWO_WORD_PHRASES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
	['of course', new Set(['of', 'is', 'not'])],
	['in fact', new Set(['of', 'is'])],
	['for example', new Set(['of', 'is'])],
	['for instance', new Set()],
	['in addition', new Set(['to'])]
]);

const OPENING_THREE_WORD_PHRASES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
	['by the way', new Set()],
	['as a result', new Set(['of'])]
]);

const GREETING_WORDS: ReadonlySet<string> = new Set(['hi', 'hello', 'hey']);

const VOCATIVE_SINGLE_OPENERS: ReadonlySet<string> = new Set([
	'thanks', 'sorry', 'welcome', 'bye', 'goodbye', 'cheers'
]);

const VOCATIVE_TWO_WORD_OPENERS: ReadonlySet<string> = new Set([
	'thank you', 'good morning', 'good afternoon', 'good evening', 'good night', 'good luck'
]);

const NON_NAME_OPENERS: ReadonlySet<string> = new Set([
	'i', 'may', 'will', 'can', 'could', 'would', 'should', 'do', 'did', 'does',
	'are', 'is', 'was', 'were', 'have', 'has', 'had', 'let', 'please', 'mark',
	'grant', 'hope', 'grace', 'art', 'bill', 'bob', 'pat', 'sue', 'rob', 'rich',
	'frank', 'just', 'even', 'only', 'still', 'well', 'now', 'then', 'here', 'there',
	'yes', 'no', 'oh', 'ah', 'hi', 'hey', 'hello', 'dear', 'the', 'a', 'an',
	'this', 'that', 'these', 'those', 'my', 'our', 'your', 'his', 'her', 'its',
	'their', 'we', 'you', 'he', 'she', 'it', 'they', 'one', 'two', 'all', 'some',
	'many', 'most', 'few', 'each', 'every', 'both', 'either', 'neither', 'none',
	'any', 'such', 'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why',
	'how', 'if', 'as', 'so', 'or', 'but', 'and', 'for', 'nor', 'yet', 'at', 'by',
	'in', 'of', 'on', 'to', 'up', 'with', 'from', 'into', 'over', 'under', 'after',
	'before', 'since', 'while', 'until', 'unless', 'because', 'although', 'though',
	'whether', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
	'sunday', 'january', 'february', 'march', 'april', 'june', 'july', 'august',
	'september', 'october', 'november', 'december'
]);

/**
 * What may follow a sentence-opening name to make it direct address ("Sam, please wait").
 * Pronouns are left out: "People we met" and "Things I like" open with a noun and a reduced
 * relative clause, which a word tagger cannot tell from "John I think".
 */
const START_VOCATIVE_FOLLOWERS: ReadonlySet<string> = new Set(['please', 'thanks', 'thank', 'sorry', 'hi', 'hello', 'hey']);

/** Days and months: capitalised nouns that are not people ("Good luck Monday"). */
const CALENDAR_WORDS: ReadonlySet<string> = new Set([
	'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
	'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
	'september', 'october', 'november', 'december'
]);

function isCapitalizedName(word: string, tag: TextMechanicsWordClass | undefined): boolean {
	if (tag !== 'noun' || word.length < 2) return false;
	const chars = Array.from(word);
	return /^\p{Lu}$/u.test(chars[0] ?? '') && chars.slice(1).some((c) => /^\p{Ll}$/u.test(c));
}

/**
 * A capitalised word after a greeting or closing ("Hi Sam", "Thanks John") is a name unless it is
 * tagged as something else: taggers often leave names untagged ("Hey Alex" is `other` to NLTagger).
 */
function isAddressedName(word: string, tag: TextMechanicsWordClass | undefined): boolean {
	return (tag === undefined || tag === 'other' || tag === 'noun') && isCapitalizedName(word, 'noun') && !CALENDAR_WORDS.has(word.toLowerCase());
}

/** A comma after a sentence-opening interjection, conjunctive adverb, or direct address. */
function openingComma(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const prev = previousWord(text, start, word);
	if (!prev || !isProse(source, prev.from, prev.to)) return null;
	const prevLower = prev.text.toLowerCase();
	const wordLower = word.toLowerCase();
	const wordTag = tagAt(tagger, prev.line, start - (prev.from - prev.offsetInLine));

	// 1. Single-word sentence-opening interjections, conjunctive adverbs, and start-of-sentence names
	if (startsSentence(source, prev.from)) {
		if (prevLower === 'yes') {
			if (wordLower !== 'and' && wordLower !== 'or') {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'no') {
			if (NO_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'well') {
			if (WELL_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'oh') {
			if (!OH_EXCLUDED_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'ok' || prevLower === 'okay') {
			if (OK_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'sure') {
			if (SURE_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'however') {
			if (wordTag !== 'adjective' && !HOWEVER_DEGREE_WORDS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'instead') {
			if (wordLower !== 'of') {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (prevLower === 'otherwise') {
			if (wordLower !== 'known') {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else if (UNAMBIGUOUS_CONJUNCTIVE_ADVERBS.has(prevLower)) {
			return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
		} else if (SENTENCE_ADVERBS_LY.has(prevLower)) {
			if (wordTag !== 'adjective' && wordTag !== 'verb') {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		} else {
			const prevTag = tagAt(tagger, prev.line, prev.offsetInLine);
			if (isCapitalizedName(prev.text, prevTag) && !NON_NAME_OPENERS.has(prevLower) && START_VOCATIVE_FOLLOWERS.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		}
	}

	// 2. Multi-word sentence-opening transitional phrases
	const prev2 = previousWord(text, prev.from, prev.text);
	if (prev2 && isProse(source, prev2.from, prev2.to)) {
		const two = `${prev2.text.toLowerCase()} ${prevLower}`;
		if (startsSentence(source, prev2.from)) {
			const excluded = OPENING_TWO_WORD_PHRASES.get(two);
			if (excluded && !excluded.has(wordLower)) {
				return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
			}
		}
		const prev3 = previousWord(text, prev2.from, prev2.text);
		if (prev3 && isProse(source, prev3.from, prev3.to)) {
			const three = `${prev3.text.toLowerCase()} ${two}`;
			if (startsSentence(source, prev3.from)) {
				const excluded = OPENING_THREE_WORD_PHRASES.get(three);
				if (excluded && !excluded.has(wordLower)) {
					return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
				}
			}
			const prev4 = previousWord(text, prev3.from, prev3.text);
			if (prev4 && isProse(source, prev4.from, prev4.to) && startsSentence(source, prev4.from)) {
				if (`${prev4.text.toLowerCase()} ${three}` === 'on the other hand') {
					return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
				}
			}
		}

		// 3. Direct address after a sentence-opening two-word closing/greeting ("Thank you John", "Good morning Sam")
		if (VOCATIVE_TWO_WORD_OPENERS.has(two) && startsSentence(source, prev2.from) && isAddressedName(word, wordTag)) {
			return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
		}
	}

	// 4. Direct address after a sentence-opening closing word ("Thanks John", "Sorry Sam"), not "Please welcome Sam"
	if (VOCATIVE_SINGLE_OPENERS.has(prevLower) && startsSentence(source, prev.from) && isAddressedName(word, wordTag)) {
		return { from: prev.to, to: prev.to, replacement: ',', checks: ['opening-comma'] };
	}

	return null;
}

/** A comma after a sentence-opening greeting before a name ("Hi, Sam"). */
function greetingComma(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const prev = previousWord(text, start, word);
	if (!prev || !isProse(source, prev.from, prev.to) || !startsSentence(source, prev.from)) return null;
	if (!GREETING_WORDS.has(prev.text.toLowerCase())) return null;
	const wordTag = tagAt(tagger, prev.line, start - (prev.from - prev.offsetInLine));
	if (!isAddressedName(word, wordTag)) return null;
	return { from: prev.to, to: prev.to, replacement: ',', checks: ['greeting-comma'] };
}

function closingSentenceStart(source: Source, lineStart: number, lineEnd: number): number {
	const { text } = source;
	let sentenceStart = lineStart;
	for (let i = lineStart; i < lineEnd; i++) {
		const c = text.charCodeAt(i);
		if (c !== 0x2e && c !== 0x3f && c !== 0x21) continue;
		if (!isProse(source, i, i + 1)) continue;
		if (c === 0x2e) {
			if (i > lineStart && text.charCodeAt(i - 1) === 0x2e) continue;
			if (i + 1 < lineEnd && text.charCodeAt(i + 1) === 0x2e) continue;
			if (i > lineStart && text.charCodeAt(i - 1) >= 0x30 && text.charCodeAt(i - 1) <= 0x39) continue;
			let wordStart = i;
			while (wordStart > lineStart && (isTextMechanicsWordCharacter(text.charCodeAt(wordStart - 1)) || text.charCodeAt(wordStart - 1) === 0x2e)) wordStart--;
			const prev = text.slice(wordStart, i).toLowerCase();
			if (ABBREVIATIONS.has(prev) || Array.from(prev).length === 1) continue;
		}
		let after = i + 1;
		if (after < lineEnd && (text.charCodeAt(after) === 0x22 || text.charCodeAt(after) === 0x201d || text.charCodeAt(after) === 0x29)) after++;
		if (after >= lineEnd || (text.charCodeAt(after) !== 0x20 && text.charCodeAt(after) !== 0x09)) continue;
		while (after < lineEnd && (text.charCodeAt(after) === 0x20 || text.charCodeAt(after) === 0x09)) after++;
		if (after < lineEnd) sentenceStart = after;
	}
	return sentenceStart;
}

const normalizeSentenceWord = (w: string) =>
	w
		.toLowerCase()
		.replace(/^[^\p{L}'’]+|[^\p{L}'’]+$/gu, '')
		.replace(/’/g, "'");

function isClosingQuestion(w0: string, w1: string): boolean {
	if (AUXILIARY_WORDS.has(w0) || CONTRACTED_WH_WORDS.has(w0)) return true;
	if (w0 === 'when' || w0 === 'where' || w0 === 'why') return AUXILIARY_WORDS.has(w1);
	if (w0 === 'how') return AUXILIARY_WORDS.has(w1) || HOW_MODIFIERS.has(w1);
	if (w0 === 'who' || w0 === 'what' || w0 === 'which' || w0 === 'whose' || w0 === 'whom') return !NOMINAL_SUBJECT_PRONOUNS.has(w1);
	return false;
}

/**
 * A full stop or question mark for the line ended at `lineEnd` (the newline): four or more words
 * of prose in the closing sentence, ending in a letter or digit, in a paragraph that isn't in a
 * list item, alert or footnote, and only when Enter ended the line rather than splitting it.
 */
function terminalPunctuation(source: Source, lineEnd: number, enterEndedLine?: boolean): TextMechanicsEdit | null {
	const { text, map } = source;
	if (lineEnd <= 0) return null;
	const endedLine = enterEndedLine ?? (lineEnd + 1 >= text.length || text.charCodeAt(lineEnd + 1) === NEWLINE);
	if (!endedLine) return null;
	const last = lineEnd - 1;
	if (!/^[\p{L}\p{N}\p{M}]$/u.test(text[last])) return null;
	const block = blockAt(map, last);
	if (!block || block.kind !== 'paragraph' || block.within.some((c) => c === 'listItem' || c === 'alert' || c === 'footnote')) return null;
	if (!isProse(source, last, last + 1) || insideUnclosedSpan(text, last)) return null;
	let lineStart = lineEnd;
	while (lineStart > 0 && text.charCodeAt(lineStart - 1) !== NEWLINE) lineStart--;
	const sentenceStart = closingSentenceStart(source, lineStart, lineEnd);
	const words = text
		.slice(sentenceStart, lineEnd)
		.split(/[ \t]+/)
		.filter((w) => /[\p{L}\p{N}]/u.test(w));
	if (words.length < 4) return null;
	const w0 = normalizeSentenceWord(words[0]);
	const w1 = normalizeSentenceWord(words[1] ?? '');
	return {
		from: lineEnd,
		to: lineEnd,
		replacement: isClosingQuestion(w0, w1) ? '?' : '.',
		checks: ['terminal-punctuation']
	};
}

/** The pronoun, `OK` or contraction fix for a whole word. */
function fixedWord(word: string, chat: boolean, on: (c: TextMechanicsCheckId) => boolean): { word: string; check: TextMechanicsCheckId } | null {
	if (on('pronoun-i') && PRONOUN_FORMS[word]) return { word: PRONOUN_FORMS[word], check: 'pronoun-i' };
	if (!chat && on('capitals') && TEXT_MECHANICS_CAPITALS[word]) return { word: TEXT_MECHANICS_CAPITALS[word], check: 'capitals' };
	if (!on('contractions')) return null;
	const lower = word.toLowerCase();
	const fixed = TEXT_MECHANICS_CONTRACTIONS[lower];
	if (!fixed) return null;
	if (lower === 'im' || lower === 'ive') return word === 'IM' || word === 'IVE' ? null : { word: fixed, check: 'contractions' };
	if (word === lower) return { word: fixed, check: 'contractions' };
	if (word === word.toUpperCase()) return { word: fixed.toUpperCase(), check: 'contractions' };
	if (word === capitalise(word)) return { word: capitalise(fixed), check: 'contractions' };
	return null; // mixed case: a name or a code word
}

/**
 * The fixes to make after the character at `boundary` was typed (the caret is just after it):
 * the word it ends, the words before it that the new word decides (`its`, `id`, `ill`, the
 * comma before "but"), and the line's full stop or question mark when it's a newline.
 */
export function textMechanicsEditsAt(text: string, boundary: number, options: TextMechanicsOptions = {}): TextMechanicsEdit[] {
	if (boundary < 0 || boundary >= text.length) return [];
	const typed = text.charCodeAt(boundary);
	if (!isTextMechanicsBoundary(typed) && typed !== NEWLINE) return [];
	const chat = options.profile === 'chat';
	const source: Source = { text, map: options.prose ?? markdownProseMap(text), chat };
	const on = (c: TextMechanicsCheckId) =>
		c === 'spelling' && !options.spelling ? false : chat && TEXT_MECHANICS_OFF_BY_DEFAULT.has(c) ? false : (options.enabled?.(c) ?? !TEXT_MECHANICS_OFF_BY_DEFAULT.has(c));

	const end = textMechanicsWordEnd(text, boundary);
	let start = end;
	while (start > 0 && isTextMechanicsWordCharacter(text.charCodeAt(start - 1))) start--;
	if (start === end || !isProse(source, start, end) || insideUnclosedSpan(text, start)) return typographyAt(source, boundary, null, on);
	const word = text.slice(start, end);
	const edits: TextMechanicsEdit[] = [];

	let replacement = word;
	const checks: TextMechanicsCheckId[] = [];
	const fixed = fixedWord(word, chat, on);
	if (fixed) {
		replacement = fixed.word;
		checks.push(fixed.check);
	} else if (
		on('spelling') &&
		word.length > 2 &&
		!(chat && TEXT_MECHANICS_CHAT_WORDS.has(word.toLowerCase())) &&
		(!hasUpper(word) || (hasUpper(Array.from(word)[0]) && !hasUpper(Array.from(word).slice(1).join(''))))
	) {
		const corrected = options.spelling!(word, start, text);
		// In chat, a correction that only changes case ("lol" → "LOL") isn't one
		if (corrected && corrected !== word && !corrected.includes(' ') && !(chat && corrected.toLowerCase() === word.toLowerCase())) {
			replacement = corrected;
			checks.push('spelling');
		}
	}
	const firstChar = Array.from(replacement)[0] ?? '';
	if (!chat && on('sentence-case') && /^\p{Ll}$/u.test(firstChar) && !hasUpper(Array.from(replacement).slice(1).join('')) && startsSentence(source, start)) {
		replacement = capitalise(replacement);
		checks.push('sentence-case');
	}
	if (checks.length && replacement !== word) edits.push({ from: start, to: end, replacement, checks });

	if (options.tagger) {
		if (on('contractions')) {
			const its = itsBefore(source, word, start, typed, options.tagger);
			if (its) edits.push(its);
			const pronoun = pronounContractionBefore(source, word, start, options.tagger);
			if (pronoun) edits.push(pronoun);
		}
		if (!chat && on('clause-comma')) {
			const comma = commaBeforeBut(source, word, start, options.tagger);
			if (comma) edits.push(comma);
		}
		if (!chat) {
			const comma = commaBeforeConjunction(source, start, word, options.tagger, on);
			if (comma) edits.push(comma);
		}
		if (!chat && on('opening-comma')) {
			const comma = openingComma(source, word, start, options.tagger);
			if (comma) edits.push(comma);
		}
		if (!chat && on('greeting-comma')) {
			const comma = greetingComma(source, word, start, options.tagger);
			if (comma) edits.push(comma);
		}
	}
	if (typed === NEWLINE && !chat && on('terminal-punctuation')) {
		const stop = terminalPunctuation(source, boundary, options.enterEndedLine);
		if (stop) edits.push(stop);
	}
	// Curly apostrophes in what the fixes write, then quotes, dashes and ellipses around the word
	if (on('curly-quotes')) {
		for (const edit of edits) {
			const curled = edit.replacement.replace(/'/g, '’');
			if (curled !== edit.replacement) {
				edit.replacement = curled;
				if (!edit.checks.includes('curly-quotes')) edit.checks.push('curly-quotes');
			}
		}
	}
	const wordEdit = edits.find((e) => e.from === start && e.to === end) ?? null;
	return [...edits, ...typographyAt(source, boundary, wordEdit ? { from: start, to: end } : null, on)];
}

const isAlphanumeric = (c: string | undefined) => !!c && /^[\p{L}\p{N}]$/u.test(c);

/**
 * Typography for the token a boundary ends (from the last space, tab or newline to the boundary
 * character itself): straight quotes and apostrophes become curly, `--` and `---` between words
 * become en and em dashes, and `...` an ellipsis. Prose only; `skip` is a range another fix
 * already rewrites (its apostrophes are curled there).
 */
function typographyAt(source: Source, boundary: number, skip: { from: number; to: number } | null, on: (c: TextMechanicsCheckId) => boolean): TextMechanicsEdit[] {
	if (!on('curly-quotes') && !on('dashes') && !on('ellipses')) return [];
	const { text, map } = source;
	let tokenStart = boundary;
	while (tokenStart > 0 && !/[ \t\n]/.test(text[tokenStart - 1])) tokenStart--;
	const end = text[boundary] === ' ' || text[boundary] === '\t' || text[boundary] === '\n' ? boundary : boundary + 1;
	if (end <= tokenStart) return [];
	const token = text.slice(tokenStart, end);
	if (/[/@#\\:_<>]/.test(token) || insideUnclosedSpan(text, tokenStart)) return [];
	const prose = (at: number) => !!proseAt(map, at) && !(skip && skip.from <= at && at < skip.to);
	const out: TextMechanicsEdit[] = [];
	for (let i = tokenStart; i < end; i++) {
		const c = text[i];
		if (on('ellipses') && c === '.' && text.slice(i, i + 3) === '...' && i + 3 <= end && text[i + 3] !== '.' && text[i - 1] !== '.' && prose(i)) {
			out.push({ from: i, to: i + 3, replacement: '…', checks: ['ellipses'] });
			i += 2;
			continue;
		}
		if (on('dashes') && c === '-' && text[i + 1] === '-' && text[i - 1] !== '-' && prose(i)) {
			const run = text[i + 2] === '-' ? 3 : 2;
			if (text[i + run] === '-') {
				i += run;
				continue;
			}
			const before = text[i - 1];
			const after = text[i + run];
			// Between words (word--word), or standing alone between spaces (word -- word); never a --flag
			const between = isAlphanumeric(before) && isAlphanumeric(after);
			const alone = (i === tokenStart || before === ' ') && (i + run === end || after === ' ' || after === '\n' || after === undefined);
			// --- is an em dash; -- is an en dash when spaced (word -- word) and an em dash between words (word--word)
			if (between || alone) out.push({ from: i, to: i + run, replacement: run === 3 || between ? '—' : '–', checks: ['dashes'] });
			i += run - 1;
			continue;
		}
		if (on('curly-quotes') && (c === '"' || c === "'") && prose(i)) {
			const before = text[i - 1];
			const opening = i === tokenStart || /[([{\u2014\u2013-]/.test(before ?? '');
			const replacement = c === '"' ? (opening ? '“' : '”') : opening && !isAlphanumeric(text[i - 1]) ? '‘' : '’';
			out.push({ from: i, to: i + 1, replacement, checks: ['curly-quotes'] });
		}
	}
	return out;
}

/**
 * What the checks look at for the boundary at `boundary`: the word before it, or the line it
 * ends when it's a newline. Null when that isn't prose, so there's nothing to show as checked.
 */
export function textMechanicsCheckedRange(text: string, boundary: number, prose?: MarkdownProseMap): { from: number; to: number } | null {
	if (boundary <= 0 || boundary >= text.length) return null;
	const source: Source = { text, map: prose ?? markdownProseMap(text) };
	const typed = text.charCodeAt(boundary);
	if (typed === NEWLINE) {
		let lineStart = boundary;
		while (lineStart > 0 && text.charCodeAt(lineStart - 1) !== NEWLINE) lineStart--;
		if (!text.slice(lineStart, boundary).trim()) return null;
		let last = boundary - 1;
		while (last > lineStart && text.charCodeAt(last) === 0x20) last--;
		return isProse(source, last, last + 1) ? { from: lineStart, to: boundary } : null;
	}
	if (!isTextMechanicsBoundary(typed)) return null;
	const end = textMechanicsWordEnd(text, boundary);
	let start = end;
	while (start > 0 && isTextMechanicsWordCharacter(text.charCodeAt(start - 1))) start--;
	if (start === end || !isProse(source, start, end) || insideUnclosedSpan(text, start)) return null;
	return { from: start, to: end };
}

/** A finding over a whole text: a fix with a sentence saying what it does. */
export interface TextMechanicsFinding extends TextMechanicsEdit {
	message: string;
}

/**
 * Every fix the checks would make in `text`, as if it had been typed: each word boundary in
 * order, on the text the earlier fixes left, and each line end as a finished line. Fixes to the
 * same word merge (a capital and an apostrophe: `its` → `It's`). Ranges are in `text` as it
 * is, and never overlap. The word at the very end (no boundary after it) is left alone.
 */
export function textMechanicsFindings(text: string, options: Omit<TextMechanicsOptions, 'enterEndedLine' | 'prose'> = {}): TextMechanicsFinding[] {
	/** Each fix in the original text (`from`, `to`) and where it is in the working text (`at`, `end`). */
	const applied: {
		from: number;
		to: number;
		at: number;
		end: number;
		replacement: string;
		checks: TextMechanicsCheckId[];
	}[] = [];
	let current = text;
	let prose = markdownProseMap(current);
	for (let i = 0; i < current.length; i++) {
		const c = current.charCodeAt(i);
		if (!isTextMechanicsBoundary(c) && c !== NEWLINE) continue;
		const edits = textMechanicsEditsAt(current, i, {
			...options,
			prose,
			enterEndedLine: c === NEWLINE ? true : undefined
		}).sort((a, b) => b.from - a.from);
		let shiftHere = 0;
		for (const edit of edits) {
			const delta = edit.replacement.length - (edit.to - edit.from);
			const inside = applied.find((f) => f.at <= edit.from && edit.to <= f.end && (edit.from !== edit.to || (f.at < edit.from && edit.from < f.end)));
			if (inside) {
				inside.replacement = inside.replacement.slice(0, edit.from - inside.at) + edit.replacement + inside.replacement.slice(edit.to - inside.at);
				for (const check of edit.checks) if (!inside.checks.includes(check)) inside.checks.push(check);
				inside.end += delta;
				for (const f of applied)
					if (f !== inside && f.at >= edit.to) {
						f.at += delta;
						f.end += delta;
					}
			} else if (applied.some((f) => (edit.from === edit.to ? f.at === edit.from && f.end === edit.from : f.at < edit.to && edit.from < f.end))) {
				continue;
			} else {
				const before = applied.filter((f) => f.end <= edit.from).reduce((sum, f) => sum + f.replacement.length - (f.to - f.from), 0);
				for (const f of applied)
					if (f.at >= edit.to) {
						f.at += delta;
						f.end += delta;
					}
				applied.push({
					from: edit.from - before,
					to: edit.to - before,
					at: edit.from,
					end: edit.from + edit.replacement.length,
					replacement: edit.replacement,
					checks: [...edit.checks]
				});
			}
			current = current.slice(0, edit.from) + edit.replacement + current.slice(edit.to);
			if (edit.from <= i) shiftHere += delta;
		}
		if (edits.length) prose = markdownProseMap(current);
		i += shiftHere;
	}
	return applied
		.filter((f) => f.replacement !== text.slice(f.from, f.to))
		.sort((a, b) => a.from - b.from)
		.map(({ from, to, replacement, checks }) => ({
			from,
			to,
			replacement,
			checks,
			message: describe(text, { from, to, replacement, checks })
		}));
}

const describe = (text: string, edit: TextMechanicsEdit) => {
	const was = text.slice(edit.from, edit.to);
	if (!was) {
		const before = text
			.slice(Math.max(0, edit.from - 24), edit.from)
			.split('\n')
			.pop()!
			.trimStart();
		return `Add "${edit.replacement}" after "${before}".`;
	}
	return `Write "${was}" as "${edit.replacement}".`;
};

/** Applies non-overlapping edits to `text`. */
export function applyTextMechanicsEdits(text: string, edits: readonly TextMechanicsEdit[]): string {
	let out = text;
	for (const edit of [...edits].sort((a, b) => b.from - a.from)) out = out.slice(0, edit.from) + edit.replacement + out.slice(edit.to);
	return out;
}
