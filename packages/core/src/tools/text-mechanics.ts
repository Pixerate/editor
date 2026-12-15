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

/** Openers that make a question on their own: auxiliaries and contracted wh-words. */
const UNAMBIGUOUS_QUESTION_WORDS = new Set([
	"who's", "what's", "why's", "how's",
	"when's", "where's", "when'd", "where'd", "when'll", "where'll", "when're", "where're", "when've", "where've",
	'is', 'are', 'am', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall',
	'may', 'might', 'have', 'has', 'had',
	"isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't", "can't", "couldn't", "won't",
	"wouldn't", "shouldn't", "mustn't", "haven't", "hasn't", "hadn't"
]);

/** Wh-words that open a question unless a subject pronoun follows ("What I want is …"). */
const WH_PRONOUNS = new Set(['who', 'what', 'which', 'whose', 'whom']);
const HOW_MODIFIERS = new Set(['many', 'much', 'long', 'often', 'far', 'old', 'soon', 'well', 'come', 'about']);
const NOMINAL_SUBJECT_PRONOUNS = new Set([
	'i', 'you', 'we', 'they', 'he', 'she', 'it',
	"i'm", "i've", "i'll", "i'd", "you're", "you've", "you'll", "you'd",
	"we're", "we've", "we'll", "we'd", "they're", "they've", "they'll", "they'd",
	"he's", "he'll", "he'd", "she's", "she'll", "she'd", "it's", "it'll", "it'd"
]);

const INVERSION_VERBS = new Set([
	'is', 'are', 'am', 'was', 'were', "isn't", "aren't", "wasn't", "weren't", "ain't",
	'do', 'does', 'did', "don't", "doesn't", "didn't",
	'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'must',
	"can't", "couldn't", "won't", "wouldn't", "shan't", "shouldn't", "mustn't",
	'have', 'has', 'had', "haven't", "hasn't", "hadn't"
]);

const NON_QUESTION_ADVERBS = new Set([
	'there', 'here', 'now', 'then', 'once', 'only', 'even', 'just', 'still', 'already', 'always', 'never', 'often', 'sometimes'
]);

const WH_MODIFIER_ADVERBS = new Set([
	'exactly', 'else', 'ever', 'precisely', 'specifically', 'roughly', 'actually', 'really', 'typically', 'usually', 'normally', 'generally'
]);

const WH_PREPOSITIONS = new Set([
	'in', 'on', 'at', 'from', 'around', 'under', 'over', 'inside', 'within', 'across', 'along',
	'near', 'by', 'for', 'of', 'through', 'throughout', 'during', 'after', 'before', 'between', 'among'
]);

const WH_DETERMINERS = new Set([
	'the', 'this', 'that', 'these', 'those', 'a', 'an', 'our', 'your', 'my', 'their', 'its', 'his', 'her',
	'each', 'every', 'any', 'which', 'what'
]);

const IMPERATIVE_AUXILIARIES = new Set(['do', "don't", 'have']);
const INVERTED_SUBJECT_PRONOUNS = new Set(['i', 'you', 'we', 'they']);
const IRREGULAR_PAST_PARTICIPLES = new Set([
	'been', 'done', 'gone', 'made', 'said', 'had', 'got', 'found', 'left', 'built', 'sent', 'kept',
	'brought', 'bought', 'thought', 'taught', 'caught', 'held', 'lost', 'met', 'paid', 'read', 'seen',
	'set', 'shut', 'sold', 'told', 'won', 'begun', 'broken', 'chosen', 'drawn', 'driven', 'eaten',
	'fallen', 'flown', 'forgotten', 'given', 'grown', 'hidden', 'known', 'ridden', 'risen', 'shown',
	'spoken', 'stolen', 'taken', 'thrown', 'woken', 'worn', 'written'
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

/** `. ? ! ; : ,` or a line break: what can end the clause a word closes. */
const isClauseStop = (c: number) => c === 0x2e || c === 0x3f || c === 0x21 || c === 0x3b || c === 0x3a || c === 0x2c || c === NEWLINE;

/** Closing quotes and brackets that can sit between a clause's last word and its stop. */
const isClosingMark = (c: number) => c === 0x22 || c === 0x201d || c === 0x29 || c === 0x5d || c === 0xbb;

/**
 * The word before one or two closing quotes or brackets that end at `boundary` (`found` in
 * `How its found".`), with a trailing straight or curly closing single quote left off (`found'`,
 * since `'` and `’` are word characters). Null when there is nothing to peel.
 */
function wordBeforeClosingMarks(text: string, boundary: number): { from: number; to: number; text: string } | null {
	let end = boundary;
	let peeled = 0;
	while (end > 0 && peeled < 2 && isClosingMark(text.charCodeAt(end - 1))) {
		end--;
		peeled++;
	}
	while (end > 1 && (text.charCodeAt(end - 1) === 0x27 || text.charCodeAt(end - 1) === 0x2019) && isTextMechanicsWordCharacter(text.charCodeAt(end - 2))) {
		end--;
		peeled++;
	}
	let start = end;
	while (start > 0 && isTextMechanicsWordCharacter(text.charCodeAt(start - 1))) start--;
	return peeled > 0 && end > start ? { from: start, to: end, text: text.slice(start, end) } : null;
}

/** Past participles that never follow a possessive `its` on their own (`its found`, `its gone`). */
const IRREGULAR_PARTICIPLES_FOR_ITS = new Set([
	'been', 'done', 'gone', 'found', 'seen', 'known', 'shown', 'given', 'taken', 'written',
	'broken', 'chosen', 'made', 'built', 'sent', 'kept', 'held', 'paid', 'sold', 'bought',
	'brought', 'caught', 'taught', 'meant', 'become', 'begun', 'driven', 'eaten', 'fallen',
	'forgotten', 'frozen', 'hidden', 'spoken', 'stolen', 'thrown', 'worn', 'grown', 'drawn',
	'flown', 'blown', 'torn', 'proven', 'shaken', 'beaten', 'gotten', 'got'
]);

/** `-ed` and `-en` words that are nouns, adjectives or base-form verbs, never the participle after `it's`. */
const NON_PARTICIPLE_ED_EN_WORDS = new Set([
	'need', 'seed', 'speed', 'feed', 'breed', 'greed', 'creed', 'weed', 'bleed', 'red', 'bed',
	'shed', 'hundred', 'sacred', 'naked', 'wicked', 'kindred', 'hatred', 'rugged', 'ragged',
	'crooked', 'beloved', 'aged', 'wretched', 'own', 'even', 'seven', 'often', 'open', 'oven',
	'garden', 'kitchen', 'children', 'golden', 'wooden', 'token', 'screen', 'green', 'queen',
	'between', 'citizen', 'linen', 'heaven', 'omen', 'women', 'men', 'ten', 'then', 'when',
	'listen', 'happen', 'chicken', 'warden', 'burden', 'pollen', 'siren', 'kitten', 'mitten',
	'eleven', 'fifteen', 'sixteen', 'teen', 'keen'
]);

/** Closed-class words that follow a participle in a clause but never a modifier. Not `and` (`its painted and tiled walls`). */
const PARTICIPLE_FOLLOWERS_FOR_ITS = new Set([
	'by', 'in', 'on', 'at', 'to', 'for', 'with', 'from', 'into', 'onto', 'through', 'under',
	'over', 'now', 'already', 'here', 'there', 'again', 'yet', 'too', 'well', 'before', 'after',
	'since', 'until', 'so', 'as', 'because', 'if', 'when', 'while', 'anyway', 'online', 'away',
	'out', 'up', 'down', 'off', 'back', 'early', 'late', 'later', 'today', 'yesterday'
]);

/** Words after which `its` can open a clause (`How its found`, `I think its done`). */
const CLAUSE_STARTERS_FOR_ITS = new Set([
	'if', 'when', 'whenever', 'where', 'wherever', 'while', 'because', 'since', 'though',
	'although', 'unless', 'until', 'once', 'that', 'whether', 'and', 'but', 'or', 'so',
	'yet', 'as', 'than', 'how', 'why', 'after', 'before',
	'think', 'thinks', 'thought', 'know', 'knows', 'knew', 'believe', 'believes', 'believed',
	'feel', 'feels', 'felt', 'hope', 'hopes', 'hoped', 'say', 'says', 'said',
	'see', 'sees', 'saw', 'find', 'finds', 'found', 'mean', 'means', 'meant',
	'guess', 'guesses', 'guessed', 'suppose', 'supposes', 'supposed',
	'sure', 'glad', 'afraid', 'happy', 'sorry', 'certain', 'clear', 'obvious', 'true',
	'maybe', 'perhaps', 'yes', 'no', 'well', 'now', 'then', 'also', 'still', 'actually',
	'probably', 'possibly', 'certainly', 'definitely', 'surely', 'really'
]);

/**
 * Whether `word` reads as a past participle after `it's`: an irregular one, or a lowercase regular
 * `-ed`/`-en` form the tagger read as a verb. With no tags, only the irregular ones.
 */
function isParticipleForIts(word: string, tag: string | undefined): boolean {
	const lower = word.toLowerCase();
	if (IRREGULAR_PARTICIPLES_FOR_ITS.has(lower)) return true;
	if (word !== lower || NON_PARTICIPLE_ED_EN_WORDS.has(lower) || lower.length < 5) return false;
	const regular = lower.endsWith('ed') ? !lower.endsWith('eed') : lower.endsWith('en') && !lower.endsWith('een');
	return regular && tag === 'verb';
}

/**
 * Whether `its` at `from` opens a clause, where `it's` fits: at a sentence start, after a comma,
 * dash or opening quote or bracket, or after a word that opens one. Not after a verb that takes an
 * object (`I like its painted`) or a preposition (`with its hidden`).
 */
function startsClauseForIts(source: Source, from: number): boolean {
	if (startsSentence(source, from)) return true;
	const { text } = source;
	let i = from;
	while (i > 0 && (text.charCodeAt(i - 1) === 0x20 || text.charCodeAt(i - 1) === 0x09)) i--;
	if (i === 0) return true;
	const c = text.charCodeAt(i - 1);
	if ([0x2c, 0x3b, 0x3a, 0x2014, 0x2013, 0x28, 0x5b, 0x22, 0x201c, 0x2018, NEWLINE].includes(c)) return true;
	let wordStart = i;
	while (wordStart > 0 && isTextMechanicsWordCharacter(text.charCodeAt(wordStart - 1))) wordStart--;
	return wordStart < i && CLAUSE_STARTERS_FOR_ITS.has(text.slice(wordStart, i).toLowerCase());
}

/** `its` before an adverb, determiner, non-3sg verb, pronoun, predicate word or confirmed predicative adjective is "it's". */
function itsBefore(source: Source, word: string, start: number, typed: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const wordLower = word.toLowerCase();
	const previous = previousWord(text, start, word);
	if (previous && previous.to - previous.from === 3 && previous.text.toLowerCase() === 'its' && isProse(source, previous.from, previous.to)) {
		if (!isBlockedBeforeIts(text, previous.from, previous.text)) {
			const tag = tagAt(tagger, previous.line, start - (previous.from - previous.offsetInLine));
			// A past participle waits for the next word: `its found objects` is possessive,
			// `How its found.` and `its found in the attic` aren't. `its been` never is.
			if (wordLower !== 'been' && isParticipleForIts(word, tag)) {
				const fixed = itsReplacement(previous.text);
				if (!isClauseStop(typed) || !startsClauseForIts(source, previous.from) || !fixed) return null;
				return { from: previous.from, to: previous.to, replacement: fixed, checks: ['contractions'] };
			}
			const isVerb = tag === 'verb' && !(wordLower.endsWith('s') && !wordLower.endsWith('ss'));
			const isImmediate =
				(tag !== undefined && (tag === 'adverb' || tag === 'determiner' || tag === 'pronoun' || isVerb)) ||
				ITS_PREDICATE_WORDS.has(wordLower) ||
				wordLower === 'been' ||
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
	// `its <participle> <by|in|now|…>`: `its done by hand`, `its gone now`
	if (
		PARTICIPLE_FOLLOWERS_FOR_ITS.has(wordLower) &&
		previous.text.toLowerCase() !== 'been' &&
		isParticipleForIts(previous.text, adjTag) &&
		startsClauseForIts(source, itsWord.from)
	) {
		const fixed = itsReplacement(itsWord.text);
		if (fixed) return { from: itsWord.from, to: itsWord.to, replacement: fixed, checks: ['contractions'] };
	}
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
/** A modal after "so" usually means "so that" ("I left early so I could catch the train"): no comma. */
const SO_PURPOSE_MODALS = new Set([
	'could', 'would', 'can', 'will', 'might', 'may', 'should', 'shall',
	"couldn't", "wouldn't", "can't", 'cannot', "won't", "shouldn't", "mightn't"
]);
/**
 * Words after a participle that make it modify the noun before it ("the families affected by
 * the fire", "the forms provided online"), not the verb of a new clause.
 */
const PARTICIPLE_MODIFIER_FOLLOWERS = new Set([
	'by', 'in', 'on', 'to', 'at', 'for', 'with', 'from', 'into', 'onto', 'under', 'over', 'through',
	'during', 'via', 'inside', 'outside', 'online', 'offline', 'here', 'there', 'below', 'above',
	'earlier', 'later', 'yesterday', 'today', 'elsewhere', 'abroad', 'overseas'
]);
const YET_EXCLUDED_BEFORE = new Set(['and', 'or', 'but', 'so', 'yet', 'for', 'not', 'as', 'just']);
const FOR_EXCLUDED_BEFORE = new Set([
	'and', 'or', 'but', 'so', 'yet', 'for',
	'wait', 'waited', 'waiting', 'look', 'looked', 'looking', 'ask', 'asked', 'asking',
	'hope', 'hoped', 'hoping', 'pay', 'paid', 'paying', 'search', 'searched', 'searching',
	'care', 'cared', 'caring', 'thank', 'thanked', 'thanking', 'apologize', 'apologized',
	'sorry', 'ready', 'good', 'bad', 'hard', 'easy', 'late', 'early', 'time', 'reason', 'need', 'plan', 'room', 'space'
]);

const isAdverbToken = (text: string, tag: TextMechanicsWordClass): boolean =>
	tag === 'adverb' || (text.length > 3 && text.toLowerCase().endsWith('ly'));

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
		// "to quickly get started": an infinitive, not a new clause's verb (the adverbs in between are stepped over)
		let j = firstVerbIndex - 1;
		while (j > 0 && isAdverbToken(clause2Text.slice(clause2[j].from, clause2[j].to), clause2[j].tag)) j--;
		if (clause2Text.slice(clause2[j].from, clause2[j].to).toLowerCase() === 'to') return null;
		for (let i = 1; i < firstVerbIndex; i++) {
			const midText = clause2Text.slice(clause2[i].from, clause2[i].to).toLowerCase();
			if (RELATIVE_PRONOUNS.has(midText)) return null;
			// "the article you sent": a pronoun after a noun phrase starts a reduced relative clause, not a new subject
			if (clause2[0].tag === 'determiner' && clause2[i].tag === 'pronoun') return null;
			if (conj.lower === 'for' && clause2[0].tag === 'determiner' && clause2[i].tag === 'preposition') return null;
		}
	}

	if (conj.lower === 'so') {
		// "so I could leave": "so that", a purpose clause, not a result
		for (let i = 0; i <= firstVerbIndex; i++) {
			const token = clause2Text.slice(clause2[i].from, clause2[i].to).toLowerCase().replace(/’/g, "'");
			if (SO_PURPOSE_MODALS.has(token) || token.endsWith("'d") || token.endsWith("'ll")) return null;
		}
	}

	let isVerbCompletion = contractedVerbOnly ? clause2.length === 2 : firstVerbIndex === clause2.length - 1;
	// "the families affected by the fire": a participle straight after a determiner and noun may
	// modify the noun, so it only counts as the clause's verb once the next word shows it isn't
	// followed by a preposition or adverb ("the team missed the train").
	const verbText = clause2Text.slice(clause2[firstVerbIndex].from, clause2[firstVerbIndex].to).toLowerCase();
	if (!contractedVerbOnly && clause2[0].tag === 'determiner' && firstVerbIndex >= 2 && looksLikePastParticiple(verbText)) {
		if (firstVerbIndex + 1 < clause2.length) {
			const next = clause2[firstVerbIndex + 1];
			const nextText = clause2Text.slice(next.from, next.to).toLowerCase();
			if (PARTICIPLE_MODIFIER_FOLLOWERS.has(nextText) || next.tag === 'preposition' || next.tag === 'adverb' || next.tag === 'conjunction') return null;
			isVerbCompletion = firstVerbIndex === clause2.length - 2;
		} else {
			isVerbCompletion = false;
		}
	}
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

interface ClauseToken {
	text: string;
	lower: string;
	from: number;
	to: number;
}

const stripLeadingQuoteMarkers = (text: string): string => {
	let i = 0;
	while (i < text.length) {
		const c = text.charCodeAt(i);
		if (c === 0x20 || c === 0x09 || c === 0x3e) i++;
		else break;
	}
	return text.slice(i);
};

const isSentenceProsePosition = (source: Source, at: number): boolean =>
	!!proseAt(source.map, at) && !insideUnclosedSpan(source.text, at);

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

/** What may follow an opening "Yes" for a comma: "Yes votes won" opens with a noun phrase. */
const YES_FOLLOWERS: ReadonlySet<string> = new Set([
	...OPENING_SUBJECT_FOLLOWERS,
	'thanks', 'thank', 'please', 'sorry', 'actually', 'really', 'of', 'indeed', 'absolutely',
	'definitely', 'exactly', 'sure', "let's", 'lets', 'sir', "ma'am", 'madam'
]);

const OH_EXCLUDED_FOLLOWERS: ReadonlySet<string> = new Set([
	'my', 'dear', 'god', 'gosh', 'boy', 'lord', 'hell', 'man', 'no'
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
 * relative clause, which a word tagger cannot tell from "John I think". "thanks" and "thank" are
 * left out too: "Sam thanks you" and "Management thanks everyone" are statements.
 */
const START_VOCATIVE_FOLLOWERS: ReadonlySet<string> = new Set(['please', 'sorry', 'hi', 'hello', 'hey']);

/** Capitalised words after a greeting or closing that are not people ("Hello World", "Welcome Home"). */
const NON_ADDRESS_WORDS: ReadonlySet<string> = new Set(['world', 'home', 'back', 'aboard']);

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
	return (
		(tag === undefined || tag === 'other' || tag === 'noun') &&
		isCapitalizedName(word, 'noun') &&
		!CALENDAR_WORDS.has(word.toLowerCase()) &&
		!NON_ADDRESS_WORDS.has(word.toLowerCase())
	);
}

/** Auxiliaries and copulas that make the capitalised word before them a subject, whatever the tagger says. */
const ADDRESS_AUXILIARIES: ReadonlySet<string> = new Set([
	'is', 'are', 'was', 'were', 'has', 'have', 'had', 'does', 'do', 'did',
	'will', 'would', 'can', 'could', 'should', 'shall', 'may', 'might', 'must',
]);

/**
 * A greeting or closing and a capitalised word are direct address only when the word after them
 * carries on the sentence. A word in Title Case ("Good Luck Charms", "Hello World Tour") or a verb
 * ("Hey Jude is a song") makes them a title or a subject, so the comma waits for that next word.
 */
function continuesAfterAddress(word: string, tag: TextMechanicsWordClass | undefined): boolean {
	if (tag === 'verb') return false;
	const lower = word.toLowerCase().replace(/’/g, "'");
	// Taggers differ on "is" after a name ("Hey Jude is"), so auxiliaries count as verbs by name
	if (ADDRESS_AUXILIARIES.has(lower)) return false;
	const first = Array.from(word)[0] ?? '';
	return !(/^\p{Lu}$/u.test(first) && lower !== 'i' && !lower.startsWith("i'"));
}

/** The word at `at` is in a heading, where "# Hello World" is a title, not a greeting. */
const isInHeading = (source: Source, at: number): boolean => blockAt(source.map, at)?.kind === 'heading';

/** A comma after a sentence-opening interjection, conjunctive adverb, or direct address. */
function openingComma(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	const prev = previousWord(text, start, word);
	if (!prev || !isProse(source, prev.from, prev.to)) return null;
	const prevLower = prev.text.toLowerCase();
	const wordLower = word.toLowerCase();
	const wordKey = wordLower.replace(/’/g, "'");
	const wordTag = tagAt(tagger, prev.line, start - (prev.from - prev.offsetInLine));

	// 1. Single-word sentence-opening interjections, conjunctive adverbs, and start-of-sentence names
	if (startsSentence(source, prev.from)) {
		if (prevLower === 'yes') {
			if (YES_FOLLOWERS.has(wordKey)) {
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
			// "However you look at it", "However strongly you feel": "in whatever way", no comma
			if (
				wordTag !== 'adjective' &&
				wordTag !== 'pronoun' &&
				!HOWEVER_DEGREE_WORDS.has(wordLower) &&
				!OPENING_SUBJECT_FOLLOWERS.has(wordKey) &&
				!wordLower.endsWith('ly')
			) {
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

		// 3. Direct address after a sentence-opening closing or greeting ("Thanks John for", "Good morning
		// Sam how"), decided once the word after the name is typed; not "Please welcome Sam", not in headings
		const prevTag = tagAt(tagger, prev.line, prev.offsetInLine);
		if (isAddressedName(prev.text, prevTag) && continuesAfterAddress(word, wordTag) && !isInHeading(source, prev2.from)) {
			if (VOCATIVE_SINGLE_OPENERS.has(prev2.text.toLowerCase()) && startsSentence(source, prev2.from)) {
				return { from: prev2.to, to: prev2.to, replacement: ',', checks: ['opening-comma'] };
			}
			const prev3 = previousWord(text, prev2.from, prev2.text);
			if (
				prev3 &&
				isProse(source, prev3.from, prev3.to) &&
				VOCATIVE_TWO_WORD_OPENERS.has(`${prev3.text.toLowerCase()} ${prev2.text.toLowerCase()}`) &&
				startsSentence(source, prev3.from)
			) {
				return { from: prev2.to, to: prev2.to, replacement: ',', checks: ['opening-comma'] };
			}
		}
	}

	return null;
}

/** A comma after a sentence-opening greeting before a name ("Hi, Sam"). */
function greetingComma(source: Source, word: string, start: number, tagger: TextMechanicsTagger): TextMechanicsEdit | null {
	const { text } = source;
	// Decided at the word after the name: "Hi Sam how" is address, "Hey Jude is a song" a title
	const name = previousWord(text, start, word);
	if (!name || !isProse(source, name.from, name.to)) return null;
	const greeting = previousWord(text, name.from, name.text);
	if (!greeting || !isProse(source, greeting.from, greeting.to) || !startsSentence(source, greeting.from)) return null;
	if (!GREETING_WORDS.has(greeting.text.toLowerCase()) || isInHeading(source, greeting.from)) return null;
	const nameTag = tagAt(tagger, name.line, name.offsetInLine);
	const wordTag = tagAt(tagger, name.line, start - (name.from - name.offsetInLine));
	if (!isAddressedName(name.text, nameTag) || !continuesAfterAddress(word, wordTag)) return null;
	return { from: greeting.to, to: greeting.to, replacement: ',', checks: ['greeting-comma'] };
}

function closingSentenceStart(source: Source, lineStart: number, lineEnd: number): number {
	const { text } = source;
	let sentenceStart = lineStart;
	while (sentenceStart < lineEnd) {
		const c = text.charCodeAt(sentenceStart);
		if (c === 0x20 || c === 0x09 || c === 0x3e) sentenceStart++;
		else break;
	}
	let i = sentenceStart;
	while (i < lineEnd) {
		const mark = text.charCodeAt(i);
		if (mark === 0x2e || mark === 0x3f || mark === 0x21) {
			if (i <= sentenceStart) {
				i++;
				continue;
			}
			if ((mark === 0x3f || mark === 0x21) && i + 1 < lineEnd && (text.charCodeAt(i + 1) === 0x3f || text.charCodeAt(i + 1) === 0x21)) {
				i++;
				continue;
			}
			if (mark === 0x2e) {
				const prevChar = text.charCodeAt(i - 1);
				if (prevChar === 0x2e || (i + 1 < lineEnd && text.charCodeAt(i + 1) === 0x2e)) {
					i++;
					continue;
				}
				if (prevChar === 0x20 || prevChar === 0x09 || (prevChar >= 0x30 && prevChar <= 0x39)) {
					i++;
					continue;
				}
				let prevStart = i;
				while (prevStart > sentenceStart && (isTextMechanicsWordCharacter(text.charCodeAt(prevStart - 1)) || text.charCodeAt(prevStart - 1) === 0x2e)) {
					prevStart--;
				}
				const prevLower = text.slice(prevStart, i).toLowerCase();
				if (ABBREVIATIONS.has(prevLower)) {
					i++;
					continue;
				}
				if (Array.from(prevLower).length === 1 && !(prevLower === 'i' && prevStart >= sentenceStart + 2)) {
					i++;
					continue;
				}
			}
			if (!isSentenceProsePosition(source, i)) {
				i++;
				continue;
			}
			let after = i + 1;
			while (after < lineEnd) {
				const c = text.charCodeAt(after);
				if (c === 0x22 || c === 0x27 || c === 0x201d || c === 0x2019 || c === 0x29 || c === 0x5d || c === 0x2a || c === 0x5f || c === 0x7e) {
					after++;
				} else {
					break;
				}
			}
			if (after >= lineEnd || (text.charCodeAt(after) !== 0x20 && text.charCodeAt(after) !== 0x09)) {
				i++;
				continue;
			}
			let next = after;
			while (next < lineEnd && (text.charCodeAt(next) === 0x20 || text.charCodeAt(next) === 0x09)) next++;
			if (next < lineEnd) {
				sentenceStart = next;
				i = next;
				continue;
			}
		}
		i++;
	}
	return sentenceStart;
}

function stripLinkDestinations(text: string): string {
	let out = '';
	let inBackticks = false;
	let i = 0;
	while (i < text.length) {
		const c = text.charCodeAt(i);
		if (c === 0x5c && i + 1 < text.length) {
			out += text.slice(i, i + 2);
			i += 2;
			continue;
		}
		if (c === 0x60) {
			inBackticks = !inBackticks;
			out += '`';
			i++;
			continue;
		}
		if (!inBackticks && c === 0x5d && i + 1 < text.length && text.charCodeAt(i + 1) === 0x28) {
			out += ']';
			i += 2;
			let depth = 1;
			while (i < text.length && depth > 0) {
				const inner = text.charCodeAt(i);
				if (inner === 0x5c) {
					i += 2;
					continue;
				}
				if (inner === 0x28) depth++;
				else if (inner === 0x29) depth--;
				i++;
			}
			continue;
		}
		out += text[i];
		i++;
	}
	return out;
}

function finalSentenceWordCount(sentence: string): number {
	return stripLinkDestinations(sentence)
		.split(/[ \t]+/)
		.filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function clauseTokens(text: string): ClauseToken[] {
	const tokens: ClauseToken[] = [];
	let i = 0;
	while (i < text.length) {
		const c = text.charCodeAt(i);
		if (c === 0x5c && i + 1 < text.length) {
			i += 2;
			continue;
		}
		// Emit a placeholder token for inline code or inline math so the following word cannot shift into slot 1
		if (c === 0x60) {
			const start = i;
			let ticks = 0;
			while (i < text.length && text.charCodeAt(i) === 0x60) {
				ticks++;
				i++;
			}
			while (i < text.length) {
				if (text.charCodeAt(i) === 0x60) {
					let run = 0;
					while (i < text.length && text.charCodeAt(i) === 0x60) {
						run++;
						i++;
					}
					if (run === ticks) break;
				} else {
					i++;
				}
			}
			tokens.push({ text: '`', lower: '`', from: start, to: i });
			continue;
		}
		if (c === 0x24) {
			const start = i;
			i++;
			while (i < text.length) {
				const inner = text.charCodeAt(i);
				if (inner === 0x5c && i + 1 < text.length) {
					i += 2;
					continue;
				}
				if (inner === 0x24) {
					i++;
					break;
				}
				i++;
			}
			tokens.push({ text: '$', lower: '$', from: start, to: i });
			continue;
		}
		if (c === 0x5d && i + 1 < text.length && text.charCodeAt(i + 1) === 0x28) {
			i += 2;
			let depth = 1;
			while (i < text.length && depth > 0) {
				const inner = text.charCodeAt(i);
				if (inner === 0x5c) {
					i += 2;
					continue;
				}
				if (inner === 0x28) depth++;
				else if (inner === 0x29) depth--;
				i++;
			}
			continue;
		}
		if (isTextMechanicsWordCharacter(c)) {
			let start = i;
			while (i < text.length && isTextMechanicsWordCharacter(text.charCodeAt(i))) i++;
			let end = i;
			while (start < end && (text.charCodeAt(start) === 0x27 || text.charCodeAt(start) === 0x2019)) start++;
			while (end > start && (text.charCodeAt(end - 1) === 0x27 || text.charCodeAt(end - 1) === 0x2019)) end--;
			if (end > start) {
				const raw = text.slice(start, end);
				tokens.push({ text: raw, lower: raw.replace(/’/g, "'").toLowerCase(), from: start, to: end });
			}
			continue;
		}
		i++;
	}
	return tokens;
}

function topLevelCommaOffsets(text: string): number[] {
	const offsets: number[] = [];
	let inBackticks = false;
	let inMath = false;
	let parenDepth = 0;
	let bracketDepth = 0;
	let inStraightQuotes = false;
	let curlyQuoteDepth = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c === 0x5c && i + 1 < text.length) {
			i++;
			continue;
		}
		if (c === 0x60) {
			inBackticks = !inBackticks;
		} else if (!inBackticks) {
			if (c === 0x24) {
				inMath = !inMath;
			} else if (!inMath) {
				if (c === 0x28) parenDepth++;
				else if (c === 0x29) {
					if (parenDepth > 0) parenDepth--;
				} else if (c === 0x5b) bracketDepth++;
				else if (c === 0x5d) {
					if (bracketDepth > 0) bracketDepth--;
				} else if (c === 0x22) inStraightQuotes = !inStraightQuotes;
				else if (c === 0x201c) curlyQuoteDepth++;
				else if (c === 0x201d) {
					if (curlyQuoteDepth > 0) curlyQuoteDepth--;
				} else if (c === 0x2c && parenDepth === 0 && bracketDepth === 0 && !inStraightQuotes && curlyQuoteDepth === 0) {
					offsets.push(i);
				}
			}
		}
	}
	return offsets;
}

/**
 * The words of the whole closing sentence, tagged once and only when asked for. Clauses read their
 * tags from it by offset: a tagger reads a clause on its own differently (see GOTCHAS.md).
 */
type SentenceTags = () => ReturnType<TextMechanicsTagger> | null;

function sentenceTags(sentence: string, tagger?: TextMechanicsTagger): SentenceTags {
	let tagged: ReturnType<TextMechanicsTagger> | null | undefined;
	return () => (tagged === undefined ? (tagged = tagger ? tagger(sentence) : null) : tagged);
}

/** The tags of `tokens`, a clause that starts `base` characters into the sentence. */
function lexicalTags(tokens: readonly ClauseToken[], base: number, sentence: SentenceTags): (TextMechanicsWordClass | null)[] {
	const tagged = sentence();
	if (!tagged) return tokens.map(() => null);
	return tokens.map((token) => {
		if (token.lower === '`' || token.lower === '$') return null;
		const at = token.from + base;
		return tagged.find((t) => t.from <= at && at < t.to)?.tag ?? null;
	});
}

const looksLikePastParticiple = (word: string): boolean => word.endsWith('ed') || IRREGULAR_PAST_PARTICIPLES.has(word);

function hasInvertedSubject(tokens: readonly ClauseToken[], base: number, sentence: SentenceTags): boolean {
	if (tokens.length < 2) return false;
	if (INVERTED_SUBJECT_PRONOUNS.has(tokens[1].lower)) return true;
	const tags = lexicalTags(tokens, base, sentence);
	let k = 1;
	if (k < tokens.length && (tags[k] === 'determiner' || WH_DETERMINERS.has(tokens[k].lower))) k++;
	while (k < tokens.length && (tags[k] === 'adjective' || (tags[k] === 'verb' && tokens[k].lower.endsWith('ing') && k > 1))) k++;
	if (
		k >= tokens.length ||
		INVERSION_VERBS.has(tokens[k].lower) ||
		(tags[k] !== 'noun' && tags[k] !== 'pronoun' && tags[k] !== null && tags[k] !== 'other')
	) {
		return false;
	}
	const verbIndex = tokens.findIndex((_t, idx) => idx > k && tags[idx] === 'verb');
	if (verbIndex < 0) return false;
	if (tokens[0].lower === 'have') return looksLikePastParticiple(tokens[verbIndex].lower);
	return true;
}

/** Whether `clause`, which starts `base` characters into the closing sentence, asks a question. */
function isQuestionClause(clause: string, base: number, sentence: SentenceTags): boolean {
	const trimmed = stripLeadingQuoteMarkers(clause);
	if (!trimmed.length) return false;
	base += clause.length - trimmed.length;
	const firstChar = trimmed[0];
	if (firstChar === '`' || firstChar === '$' || firstChar === '<') return false;

	const tokens = clauseTokens(trimmed);
	const first = tokens[0]?.lower ?? '';
	if (!first) return false;
	const second = tokens[1]?.lower ?? '';
	if (WH_PRONOUNS.has(first)) return !NOMINAL_SUBJECT_PRONOUNS.has(second);
	if (first === 'why') return INVERSION_VERBS.has(second);
	if (first === 'how') return INVERSION_VERBS.has(second) || HOW_MODIFIERS.has(second);
	if (UNAMBIGUOUS_QUESTION_WORDS.has(first)) return true;
	if (first !== 'when' && first !== 'where') return false;

	if (tokens.length >= 2 && INVERSION_VERBS.has(tokens[1].lower)) return true;

	const commas = topLevelCommaOffsets(trimmed);

	// Parenthetical interruption immediately after "When," / "Where," ("When, if ever, does this happen")
	if (commas.length >= 2) {
		const beforeFirst = trimmed.slice(0, commas[0]);
		if (clauseTokens(beforeFirst).length === 1 && commas[1] + 1 < trimmed.length) {
			const afterSecond = trimmed.slice(commas[1] + 1);
			if (clauseTokens(afterSecond).length > 0) {
				// Blank out the parenthetical so the words keep their offsets into the sentence
				const padded = trimmed.slice(0, tokens[0].to) + ' '.repeat(commas[1] + 1 - tokens[0].to) + afterSecond;
				return isQuestionClause(padded, base, sentence);
			}
		}
	}

	const leadingClause = commas.length ? trimmed.slice(0, commas[0]) : trimmed;
	const leadTokens = clauseTokens(leadingClause);
	const leadTags = lexicalTags(leadTokens, base, sentence);

	const isInvertedVerbAfterModifier = (idx: number): boolean => {
		if (idx + 1 >= leadTokens.length) return false;
		const verb = leadTokens[idx].lower;
		if (!INVERSION_VERBS.has(verb)) return false;
		if (verb === 'do' || verb === "don't" || verb === 'have') {
			const next = leadTokens[idx + 1].lower;
			if (INVERTED_SUBJECT_PRONOUNS.has(next)) return true;
			return idx + 2 < leadTokens.length && leadTags.slice(idx + 2).includes('verb');
		}
		return true;
	};

	if (leadTokens.length >= 4) {
		const w1 = leadTokens[1].lower;
		if (!NON_QUESTION_ADVERBS.has(w1) && (leadTags[1] === 'adverb' || WH_MODIFIER_ADVERBS.has(w1)) && isInvertedVerbAfterModifier(2)) {
			return true;
		}
		if (w1 !== 'to' && (leadTags[1] === 'preposition' || WH_PREPOSITIONS.has(w1))) {
			let k = 2;
			if (k < leadTokens.length && (leadTags[k] === 'determiner' || WH_DETERMINERS.has(leadTokens[k].lower))) k++;
			if (k < leadTokens.length && leadTags[k] === 'adjective' && !INVERSION_VERBS.has(leadTokens[k].lower)) k++;
			if (
				k < leadTokens.length &&
				!INVERSION_VERBS.has(leadTokens[k].lower) &&
				(leadTags[k] === 'noun' || leadTags[k] === null || leadTags[k] === 'other')
			) {
				k++;
				if (isInvertedVerbAfterModifier(k)) return true;
			}
		}
	}

	if (commas.length && commas[0] + 1 < trimmed.length) {
		const mainClause = trimmed.slice(commas[0] + 1);
		const mainBase = base + commas[0] + 1;
		const mainTokens = clauseTokens(mainClause);
		const head = mainTokens[0]?.lower;
		if (head) {
			if (IMPERATIVE_AUXILIARIES.has(head) && !hasInvertedSubject(mainTokens, mainBase, sentence)) {
				return false;
			}
			return isQuestionClause(mainClause, mainBase, sentence);
		}
	}

	return false;
}

/**
 * A full stop or question mark for the line ended at `lineEnd` (the newline): inspects only the
 * final sentence on the line (after any mid-line `.`, `?`, or `!` sentence boundary), requires at
 * least 4 words in that final sentence, and distinguishes declarative `"When"` / `"Where"`
 * subordinate clauses from genuine questions.
 */
function terminalPunctuation(
	source: Source,
	lineEnd: number,
	enterEndedLine?: boolean,
	priorEdits: readonly TextMechanicsEdit[] = [],
	tagger?: TextMechanicsTagger
): TextMechanicsEdit | null {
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
	let resolved = text.slice(sentenceStart, lineEnd);
	const localEdits = priorEdits
		.filter((e) => e.from >= sentenceStart && e.to <= lineEnd)
		.sort((a, b) => b.from - a.from);
	for (const edit of localEdits) {
		const localFrom = edit.from - sentenceStart;
		const localTo = edit.to - sentenceStart;
		if (localTo <= resolved.length) {
			resolved = resolved.slice(0, localFrom) + edit.replacement + resolved.slice(localTo);
		}
	}
	const finalSentence = stripLeadingQuoteMarkers(resolved);
	if (finalSentenceWordCount(finalSentence) < 4) return null;
	return {
		from: lineEnd,
		to: lineEnd,
		replacement: isQuestionClause(finalSentence, 0, sentenceTags(finalSentence, tagger)) ? '?' : '.',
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
	// A closing quote or bracket between a clause's last word and its stop still ends the
	// clause: `"How its found".`, `(how its done).`
	const quoted = isClauseStop(typed) ? wordBeforeClosingMarks(text, boundary) : null;
	if (start === end && quoted && !chat && on('contractions') && options.tagger && isProse(source, quoted.from, quoted.to)) {
		const its = itsBefore(source, quoted.text, quoted.from, typed, options.tagger);
		if (its) return [its, ...typographyAt(source, boundary, null, on)];
	}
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
			const its = itsBefore(source, quoted?.from === start ? quoted.text : word, start, typed, options.tagger);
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
		const stop = terminalPunctuation(source, boundary, options.enterEndedLine, edits, options.tagger);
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
