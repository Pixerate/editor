import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markdownProseMap } from '../src/tools/markdown-prose';
import { applyTextMechanicsEdits, textMechanicsCheckedRange, textMechanicsEditsAt, textMechanicsFindings, textMechanicsWordEnd } from '../src/tools/text-mechanics';
import { createTextMechanicsToolProvider } from '../src/tools/text-mechanics-tools';
import { lexiconTagger, runTextMechanicsScenario, textMechanicsContracts, TEXT_MECHANICS_LEXICON, TEXT_MECHANICS_SCENARIOS } from '../src/tools/text-mechanics-contracts';

/** What each scenario must leave: Swash's writing partner tests (Pixerate/Swash Tests/WritingPartner). */
const EXPECTED: Record<string, string> = {
	'capital I': 'So I think ',
	"i'm": "Then I'm off ",
	'a contraction': "I don't know ",
	'a contraction before a comma': "It doesn't matter, ",
	'a capitalised contraction': "Don't go ",
	'an upper-case contraction': "DON'T STOP ",
	im: "Well, I'm here ",
	'real words without an apostrophe stay': 'Its fine, well see ',
	'its before an adverb': "It's really interesting ",
	'its before a determiner': "I think it's a good day ",
	'its before a verb': "It's going well ",
	'Its before not': "It's not fine ",
	'its before a pronoun': "I know it's me ",
	'its before a noun stays': 'The dog wagged its tail ',
	'Its before a noun stays': 'Its colour is red ',
	'its before an adjective stays': 'In its own way ',
	'its about stays': 'Its about time ',
	'its in code stays': 'See `its really` ',
	'wont stays': 'The wont of it ',
	'mixed case stays': 'iPhone is here ',
	'a name stays': 'Ask McDonalds now ',
	'its before an unknown word stays': 'Its really here ',
	'after a full stop': 'Hello world. This is it ',
	'after ? and !, and OK': 'Really? Yes! OK ',
	'not after an abbreviation': 'See e.g. this one ',
	'not after a decimal': 'It costs 3.50 today ',
	'not after an ellipsis': 'Wait... and then ',
	'not after an initial': 'Ask J. smith ',
	'after a closing quote': 'He said "done." Then left ',
	'each line is a sentence': 'First line\nSecond line ',
	'a heading': '# Hello there ',
	'a list item': '- Buy milk ',
	'a quote': '> Quoted text ',
	'closed bold that starts a paragraph gets its capital': '**Bold** start ',
	'bold being typed': '**Bold start ',
	'a word inside closing bold': "I **don't** care ",
	'a word inside closing underscores': "_I don't know_ ",
	'closing underscores inside an identifier stay': 'See snake_case_name_ now ',
	'a code span': '`dont i` ',
	'a code block': '```\ndont i \n',
	math: '$x i y$ ',
	'a URL': 'See https://example.com/dont I ',
	'an email': 'Mail me@dont.com ',
	'a tag': 'Tag #dont here ',
	'an identifier': 'A file_dont name ',
	HTML: '<span>dont</span> ',
	'a table': '| a | b |\n|---|---|\n| dont | i |',
	'a full stop': 'This is a whole sentence.\n',
	'a full stop, then a blank line': 'This is a whole sentence.\n\n',
	'a question mark': 'How does this work then?\n',
	'too short': 'Too short\n\n',
	'already punctuated': 'Already done here, really.\n\n',
	'only the long line': 'Roses are red\nViolets are blue now.\n',
	'three lines': "It's really interesting becuase I don't know how to do this any more.\nWhat could be happenign here?\nThis should be capitilised but isn't.\n",
	'three words get no full stop': "Ends in isn't\n",
	'Enter that splits a line adds nothing': 'Split this line here and\n there',
	'not in a list item': '- A list item with words\n\n',
	'not in a heading': '# A heading with four words\n\n',
	'not after code': 'Ends with a `code span`\n\n',
	'not after a link': 'It ends with a [link here](https://x.y)\n\n',
	'chat keeps capitals and full stops out': "ok so I don't know\n\n",
	'after a paragraph': 'Intro.\n\nSo I ',
	'between paragraphs': "Para one.\n\nDon't \n\nPara two.",
	spelling: 'The dog was there because I said so.\n',
	'spelling, then a capital': 'Because ',
	'no spelling in code': 'See `becuase` ',
	'spelling off': 'Teh ',
	'no spelling for two-letter words': 'Ab ',
	'no spelling for mixed case': 'McDonlads ',
	'no corrections that split a word': 'Hte ',
	'contractions off': 'So I dont ',
	"OK, a comma and I'd": "This is OK, but for now I'd like to see what can be done to make it better.\n",
	"I'll": "I'll be there soon ",
	'ill as an adjective stays': 'I feel ill today ',
	'id as a noun stays': 'The id field is empty ',
	'a comma before but': 'I tried, but it failed ',
	'no comma between adjectives': 'It was cheap but good ',
	'no comma in not … but': 'Not red but blue ',
	'no comma in nothing but': 'I have nothing but the best ',
	'no second comma': 'It works, but it is slow ',
	'Ok stays': 'Ok so ',
	'a table row before its delimiter': '| dont | i |\n|---|---|\n',
	'front matter being typed': '---\ntitle: dont i\n---\n',
	"an image's title": '![alt](img.png "dont i") ',
	'a reference definition': '[ref]: https://x.y "dont i"\n',
	'curly quotes': '“hello” she said ',
	'a curly apostrophe': 'Don’t stop ',
	'a contraction with a curly apostrophe': 'Don’t stop ',
	'an en dash': 'Wait – what ',
	'an em dash': 'A long—winded day ',
	'an em dash between words': 'It works—mostly ',
	'not a --flag': 'Use --verbose here ',
	'an ellipsis': 'Wait… and then ',
	'single quotes and an apostrophe': 'It’s ‘quoted’ text ',
	'no typography in code': "See `don't` ",
	'quotes around a sentence end': 'He said “done.” Then left ',
	"it's with a curly apostrophe": 'It’s really odd ',
	'typography is off by default': 'Wait -- "what" ',
	'chat shorthand is not spelling': 'lol the cat ',
	"chat leaves Slack's syntax alone": "ping <!here> don't ",
	'chat: a word inside Slack bold': "*don't* ",
	'chat: words inside Slack italics': "_I don't know_ ",
	'chat: a word inside Slack strikethrough': "~can't~ ",
	'chat: double underscores are emphasis': "__don't__ ",
	'chat: an identifier with an underscore stays': 'file_dont ',
	'no typography in chat': "wait -- don't ",
	'its before a plural-noun verb homograph stays': 'Whether its fixes are ',
	'Its before a predicative adjective + to': "It's easy to add ",
	'its before a predicative adjective + pronoun contraction': "If it's stable we've ",
	'its before much': "I tried, but it's much harder ",
	'its before ok': "I tried and it's OK ",
	'its before a line-ending adjective': "I think it's fine.\n",
	'its before an attributive adjective + noun stays': 'Its old colour is red ',
	'its been': "It's been a while ",
	'its before a participle at a clause end': "How it's found.",
	'its before a participle + preposition': "I think it's done by hand ",
	'its before a participle + noun stays': 'Its found objects ',
	'its before a regular participle + noun stays': 'Its painted walls ',
	'its after a verb and before a participle stays': 'I like its painted.',
	'its before a participle and a closing quote': 'He asked how it\'s found".',
	'its before a participle and a closing bracket': "(How it's done).",
	'question then declarative statement gets a full stop': 'How does this work? That is the whole point.\n',
	'subordinate When clause gets a full stop': 'When a sentence finishes, it keeps pace.\n',
	'interrogative When question gets a question mark': 'When does a sentence finish?\n',
	'feel ill before when stays ill': 'I feel ill when it fails ',
	'no ill will stays ill': 'No ill will here ',
	'ill effects stays ill': 'Ill effects are rare ',
	'subject ill before bare verb when tagged adjective': "- I'll post the report ",
	'sentence-start ill before bare verb when tagged noun': "Done. I'll check tomorrow ",
	'chat: subject id before like when tagged interjection': "I'd like to help ",
	'subject Id before rather when tagged noun': "I'd rather wait here ",
	'user id before is stays id': 'User id is empty ',
	'non-leading I. splits sentence into a question': 'It was I. Where did everyone go?\n',
	'quoted question before declarative statement gets a full stop': 'He said "Done?!" Then he left early.\n',
	'inline code how opener gets a full stop': '`how` IS a keyword here.\n',
	'closing sentence under four words gets no terminal punctuation': 'How does this work? Too short\n',
	'I. Asimov stays a single sentence': 'Ask I. Asimov why this happened.\n',
	'question mark inside link title is ignored': 'How about [guide](https://example.com "Wait? Here") today?\n',
	'question mark inside inline code is ignored': 'See `a? b` when this runs.\n',
	'blockquote subordinate When clause gets a full stop': '> When a sentence finishes, it keeps pace.\n',
	'When with inline code placeholder and comma imperative gets a full stop': 'When `foo` is nil, return early.\n',
	'When in doubt, do command gets a full stop': 'When in doubt, do the simplest thing.\n',
	"When in doubt, don't command gets a full stop": "When in doubt, don't break the build.\n",
	'Where possible, have command gets a full stop': 'Where possible, have the build run tests.\n',
	"contracted When's question gets a question mark": "When's the next release coming?\n",
	'adverb-modified When question gets a question mark': 'When exactly did the build fail?\n',
	'prepositional Where question gets a question mark': 'Where in the world is Carmen?\n',
	'parenthetical When, if ever, question gets a question mark': 'When, if ever, does this happen?\n',
	'When in doubt, inverted do you question gets a question mark': 'When in doubt, do you call me?\n',
	'When clause before inverted have participle question gets a question mark': 'When the rain stops, have the builds finished?\n',
	'What before a subject pronoun opens a statement': 'What I want is a quiet weekend.\n',
	'Who before a subject pronoun opens a statement': 'Who you know matters more than skill.\n',
	'How before a subject pronoun opens a statement': 'How I wish we had stayed longer.\n',
	'Why without an auxiliary opens a statement': 'Why we left early is still a mystery.\n',
	'What before an auxiliary asks a question': 'What did you think of the film?\n',
	'How many asks a question': 'How many people came to the talk?\n',
	'opening Yes gets a comma': "Yes, that's right ",
	'opening No before pronoun gets a comma': 'No, I think ',
	'No problem stays without a comma': 'No problem here ',
	'opening Well before pronoun gets a comma': 'Well, we tried ',
	'Well done stays without a comma': 'Well done ',
	'opening However gets a comma': 'However, the plan failed ',
	'However hard stays without a comma': 'However hard we tried ',
	'opening Therefore gets a comma': 'Therefore, it works ',
	'opening Of course gets a comma': 'Of course, we can ',
	'opening In fact gets a comma': 'In fact, it works ',
	'opening For example gets a comma': 'For example, we see ',
	'direct address Thanks John gets a comma': 'Thanks, John for the help ',
	'Thanks for stays without a comma': 'Thanks for now ',
	'greeting Hi Sam gets a comma': 'Hi, Sam how are you ',
	'greeting disabled keeps Hi Sam': 'Hi Sam how are you ',
	'opening-comma disabled keeps However': 'However the plan failed ',
	'chat keeps opening and greeting commas out': 'yes I know. hi Sam how are you ',
	'direct address Good morning Sam gets a comma': 'Good morning, Sam how are you ',
	'opening name before please gets a comma': 'Sam, please wait ',
	'welcome mid-sentence keeps the name without a comma': 'Please welcome Sam to the team ',
	'Good luck Monday stays without a comma': 'Good luck Monday ',
	'opening noun before a pronoun stays without a comma': 'People we met ',
	'greeting before an untagged name gets a comma': 'Hey, Alex how are you ',
	'However you look at it stays without a comma': 'However you look at it ',
	'However we do it stays without a comma': 'However we do it ',
	'However strongly stays without a comma': 'However strongly you feel ',
	'opening Yes before of course gets a comma': 'Yes, of course ',
	'Yes votes stays without a comma': 'Yes votes won ',
	'Oh no stays without a comma': 'Oh no that is bad ',
	'opening name before thanks stays without a comma': 'Sam thanks you ',
	'opening noun before thanks stays without a comma': 'Management thanks everyone ',
	'Hello World stays without a comma': 'Hello World is a program ',
	'Hey Jude before a verb stays without a comma': 'Hey Jude is a song ',
	'Hey Jude before Title Case stays without a comma': 'Hey Jude Band played ',
	'a greeting in a heading stays without a comma': '# Hi Sam how are you ',
	'Welcome Home stays without a comma': 'Welcome Home everyone ',
	'Good Luck Charms stays without a comma': 'Good Luck Charms are popular ',
	'a name ending the line stays without a comma': 'Thanks John\n',
	'a comma before and': 'I finished the draft, and I sent it to Sam ',
	'a comma before or': 'We can leave now, or we can wait until tomorrow ',
	'a comma before so': 'It was late, so we left ',
	'a comma before yet': 'It is small, yet it is fast ',
	'a comma before for': 'He stayed home, for he was ill ',
	'no comma in short clauses with and': 'I tried and we left ',
	'no comma in list with and': 'I bought apples and pears ',
	'no comma in compound predicate with and': 'I went home and slept ',
	'no comma in relative clause after and': 'I visited the museum and the park that opened yesterday ',
	'no comma in short clauses with or': 'We can stay or we can go ',
	'no comma in so that': 'I left early so that I could catch the train ',
	'no comma in not yet': 'It is not yet ready ',
	'no comma before for as preposition': 'I waited for the bus to arrive ',
	'no comma before for with object pronoun': 'I bought it for you today ',
	'no comma before for with relative clause': 'I am looking for a job that pays well ',
	'clause-comma-and off': 'I finished the draft and I sent it to Sam ',
	'a comma before and with a noun-phrase subject': 'The meeting ran long, and the team missed the train ',
	'no comma before and with a reduced relative clause': 'I finally read the book and the article you sent ',
	'no comma before for with a participle after the noun': 'We set up a small fund for the families affected by the fire ',
	'no comma before for with a participle before in': 'She donated her old books for the children enrolled in the program ',
	'no comma before or with a participle before online': 'You can pay by card at the front desk or the forms provided online ',
	'no comma before and with a participle before to': 'I read the whole long email and the report attached to it was useful ',
	'no comma in so with a modal': 'I wrote the report quickly so I could leave early ',
	'no comma before or with to, an adverb and a verb': 'I do not need an account or an internet connection to quickly get started ',
	'no comma before for with a reduced relative clause': 'I voted for the plan we discussed '
};

describe('text mechanics typing scenarios', () => {
	it('has an expected result for every scenario, and names are unique', () => {
		const names = TEXT_MECHANICS_SCENARIOS.map((s) => s.name);
		expect(new Set(names).size).toBe(names.length);
		expect(names.filter((n) => !(n in EXPECTED))).toEqual([]);
	});

	for (const scenario of TEXT_MECHANICS_SCENARIOS) {
		it(scenario.name, () => {
			expect(runTextMechanicsScenario(scenario).text).toBe(EXPECTED[scenario.name]);
		});
	}

	it('records which checks fired, in order', () => {
		expect(
			runTextMechanicsScenario({
				name: 'x',
				typed: 'so i dont ',
				disabled: ['contractions']
			}).checks
		).toEqual(['sentence-case', 'pronoun-i']);
		expect(
			runTextMechanicsScenario({
				name: 'x',
				typed: 'teh dog ',
				spelling: { teh: 'the' }
			}).checks
		).toEqual(['spelling', 'sentence-case']);
	});
});

describe('textMechanicsEditsAt', () => {
	const tagger = lexiconTagger(TEXT_MECHANICS_LEXICON);

	it('fixes the word a boundary ends, with the checks it applies', () => {
		expect(textMechanicsEditsAt('so i dont ', 9)).toEqual([{ from: 5, to: 9, replacement: "don't", checks: ['contractions'] }]);
		expect(textMechanicsEditsAt('dont ', 4)).toEqual([
			{
				from: 0,
				to: 4,
				replacement: "Don't",
				checks: ['contractions', 'sentence-case']
			}
		]);
	});

	it('only runs at a boundary, inside the text', () => {
		expect(textMechanicsEditsAt('dont', 3)).toEqual([]);
		expect(textMechanicsEditsAt('dont ', 5)).toEqual([]);
		expect(textMechanicsEditsAt('dont ', -1)).toEqual([]);
	});

	it('leaves the ambiguous words alone without a tagger', () => {
		expect(textMechanicsEditsAt('I think its a ', 13)).toEqual([]);
		expect(textMechanicsEditsAt('I think its a ', 13, { tagger })).toEqual([{ from: 8, to: 11, replacement: "it's", checks: ['contractions'] }]);
	});

	it('takes the enter-ended-line hint over what follows the newline', () => {
		const text = 'this is a whole line\nnext';
		expect(textMechanicsEditsAt(text, 20).some((e) => e.replacement === '.')).toBe(false);
		expect(textMechanicsEditsAt(text, 20, { enterEndedLine: true }).some((e) => e.replacement === '.')).toBe(true);
	});

	it('uses a prose map the host already has', () => {
		const text = 'see `x` dont ';
		const prose = markdownProseMap(text);
		expect(textMechanicsEditsAt(text, 12, { prose })).toEqual(textMechanicsEditsAt(text, 12));
	});
});

describe('textMechanicsCheckedRange', () => {
	it('is the word before a space, or the line before a newline, when it is prose', () => {
		expect(textMechanicsCheckedRange('so i dont ', 9)).toEqual({
			from: 5,
			to: 9
		});
		expect(textMechanicsCheckedRange('hello there\n', 11)).toEqual({
			from: 0,
			to: 11
		});
		expect(textMechanicsCheckedRange('see `code` ', 10)).toBeNull();
		expect(textMechanicsCheckedRange('https://x.y/dont ', 16)).toBeNull();
		expect(textMechanicsCheckedRange('a\n\n', 2)).toBeNull();
	});

	it('is the word inside closing emphasis markers, not the markers (#899)', () => {
		expect(textMechanicsCheckedRange('so *dont* ', 9)).toEqual({ from: 4, to: 8 });
		expect(textMechanicsCheckedRange('_i dont_ ', 8)).toEqual({ from: 3, to: 7 });
		expect(textMechanicsCheckedRange('snake_case_ ', 11)).toBeNull();
	});
});

describe('textMechanicsWordEnd', () => {
	it('steps back over closing emphasis only when the same markers open a token on the line', () => {
		expect(textMechanicsWordEnd('**dont** ', 8)).toBe(6);
		expect(textMechanicsWordEnd('_i ~cant~ ', 9)).toBe(8);
		expect(textMechanicsWordEnd('a_b_ ', 4)).toBe(4); // intraword: no opener
		expect(textMechanicsWordEnd('*x\ndont* ', 8)).toBe(8); // the opener is on another line
		expect(textMechanicsWordEnd('dont ', 4)).toBe(4);
		expect(textMechanicsWordEnd('a ** ', 4)).toBe(4);
	});
});

describe('textMechanicsFindings', () => {
	it('finds every fix in a whole text, without overlaps, and they apply cleanly', () => {
		const text = 'so i dont know. its really odd now\n';
		const findings = textMechanicsFindings(text, {
			tagger: lexiconTagger(TEXT_MECHANICS_LEXICON)
		});
		expect(findings.map((f) => [text.slice(f.from, f.to), f.replacement])).toEqual([
			['so', 'So'],
			['i', 'I'],
			['dont', "don't"],
			['its', "It's"],
			['', '.']
		]);
		expect(findings[0].message).toBe('Write "so" as "So".');
		expect(applyTextMechanicsEdits(text, findings)).toBe("So I don't know. It's really odd now.\n");
	});

	it('leaves code, math and tables alone', () => {
		const text = '```\ndont i\n```\n\n| dont | i |\n|---|---|\n| a | b |\n\n$dont i$ ok\n';
		expect(textMechanicsFindings(text).map((f) => text.slice(f.from, f.to))).toEqual(['ok']);
	});
});

describe('markdownProseMap', () => {
	it('reads blocks, their containers and where their text starts', () => {
		const map = markdownProseMap('---\ntitle: x\n---\n# Head\n\n- item\n  more\n\n> [!NOTE]\n> careful\n\n> quoted\n\n    code\n\n[^1]: a note\n');
		expect(map.blocks.map((b) => [b.kind, b.within.join('/')])).toEqual([
			['frontMatter', ''],
			['heading', ''],
			['paragraph', 'listItem'],
			['paragraph', 'alert'],
			['paragraph', 'quote'],
			['code', ''],
			['paragraph', 'footnote']
		]);
	});

	it("leaves code spans, links' addresses, images and HTML out of the prose", () => {
		const text = 'see `x` and [a](http://b) ![i](j) <b>c</b> done';
		const prose = markdownProseMap(text)
			.prose.map((r) => text.slice(r.from, r.to))
			.join('|');
		expect(prose).toBe('see | and [a]| | |c| done');
	});
});

describe('the text-mechanics contracts', () => {
	it('are current in @pixerate/conformance', () => {
		const dir = new URL('../../conformance/domains/text-mechanics/', import.meta.url);
		const contracts = textMechanicsContracts();
		expect(readdirSync(dir).sort()).toEqual(Object.keys(contracts).sort());
		for (const [file, value] of Object.entries(contracts)) {
			expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8')), file).toEqual(JSON.parse(JSON.stringify(value)));
		}
	});
});

describe('createTextMechanicsToolProvider', () => {
	const tools = (provider: ReturnType<typeof createTextMechanicsToolProvider>) => (typeof provider.tools === 'function' ? provider.tools() : provider.tools);
	const call = (provider: ReturnType<typeof createTextMechanicsToolProvider>, name: string, args: Record<string, unknown> = {}) =>
		tools(provider)
			.find((t) => t.name === name)!
			.handler(args, {} as never) as any;

	it('checks a text and fixes it as one undo step', () => {
		let text = 'so i dont know it\n';
		const steps: string[] = [];
		const provider = createTextMechanicsToolProvider({
			getText: () => text,
			applyEdits: (edits, actionName) => {
				text = applyTextMechanicsEdits(text, edits);
				steps.push(actionName);
			}
		});
		expect(tools(provider).map((t) => t.name)).toEqual(['check_text_mechanics', 'fix_text_mechanics']);
		const report = call(provider, 'check_text_mechanics');
		expect(report.count).toBe(4);
		expect(report.findings[2]).toMatchObject({
			check: 'contractions',
			text: 'dont',
			replacement: "don't",
			from: 5,
			to: 9
		});
		expect(report.note).toMatch(/spell/);
		expect(call(provider, 'check_text_mechanics', { checks: ['pronoun-i'] }).count).toBe(1);
		expect(call(provider, 'fix_text_mechanics')).toEqual({
			fixed: 4,
			byCheck: {
				'pronoun-i': 1,
				contractions: 1,
				'sentence-case': 1,
				'terminal-punctuation': 1
			}
		});
		expect(text).toBe("So I don't know it.\n");
		expect(steps).toEqual(['Fix Punctuation and Spelling']);
		expect(call(provider, 'check_text_mechanics').ok).toBe(true);
	});

	it('offers only the check while the text is read-only, and the fix refuses with the reason', () => {
		let reason: string | null = 'The document is locked.';
		const provider = createTextMechanicsToolProvider({
			getText: () => 'i ',
			applyEdits: () => {},
			readOnlyReason: () => reason
		});
		expect(tools(provider).map((t) => t.name)).toEqual(['check_text_mechanics']);
		reason = null;
		expect(tools(provider).map((t) => t.name)).toEqual(['check_text_mechanics', 'fix_text_mechanics']);
		const fix = tools(provider).find((t) => t.name === 'fix_text_mechanics')!;
		reason = 'The document is locked.';
		expect(() => fix.handler({}, {} as never)).toThrow('The document is locked.');
		expect(tools(createTextMechanicsToolProvider({ getText: () => '' })).map((t) => t.name)).toEqual(['check_text_mechanics']);
	});
});

describe('final-sentence boundary scanning and When/Where disambiguation', () => {
	const terminalAtEnd = (line: string, tagger?: Parameters<typeof textMechanicsEditsAt>[2]['tagger']) => {
		const text = `${line}\n`;
		const edits = textMechanicsEditsAt(text, text.length - 1, { enterEndedLine: true, tagger });
		return edits.find((e) => e.checks.includes('terminal-punctuation'))?.replacement ?? null;
	};

	it('scans non-leading I. as a sentence boundary while keeping J. Smith and I. Asimov intact', () => {
		expect(terminalAtEnd('It was I. Where did everyone go')).toBe('?');
		expect(terminalAtEnd('Ask I. Asimov why this happened')).toBe('.');
		expect(terminalAtEnd('Ask J. Smith where everyone went')).toBe('.');
	});

	it('ignores mid-line .?! inside link titles, inline code, and closing delimiter runs', () => {
		expect(terminalAtEnd('How about [guide](https://example.com "Wait? Here") today')).toBe('?');
		expect(terminalAtEnd('`how` is a keyword in Python')).toBe('.');
		expect(terminalAtEnd('He said "Done?!" Then he left early')).toBe('.');
	});

	it('ends wh-word statements with a full stop and wh-word questions with a question mark', () => {
		expect(terminalAtEnd('What I want is a quiet weekend')).toBe('.');
		expect(terminalAtEnd('Who you know matters more than skill')).toBe('.');
		expect(terminalAtEnd('How I wish we had stayed longer')).toBe('.');
		expect(terminalAtEnd('Why we left early is still a mystery')).toBe('.');
		expect(terminalAtEnd('What did you think of the film')).toBe('?');
		expect(terminalAtEnd('Why did we leave so early')).toBe('?');
		expect(terminalAtEnd('How long will the build take')).toBe('?');
		expect(terminalAtEnd('Whose idea was the late start')).toBe('?');
	});

	it('tags the whole closing sentence once and reads each clause from it', () => {
		const calls: string[] = [];
		const tagger = (text: string) => {
			calls.push(text);
			return Array.from(text.matchAll(/[\p{L}\p{N}'’]+/gu), (m) => ({ from: m.index!, to: m.index! + m[0].length, tag: 'other' as const }));
		};
		const line = 'He left. When in doubt, do the simplest thing';
		expect(terminalAtEnd(line, tagger)).toBe('.');
		// Other checks may tag the line; terminal punctuation tags the closing sentence, never a clause
		expect(calls.filter((c) => c !== line)).toEqual(['When in doubt, do the simplest thing']);
	});

	it('disambiguates When/Where clauses with omitted or all-other taggers (Simulator fallback)', () => {
		const otherTagger = (text: string) =>
			Array.from(text.matchAll(/[\p{L}\p{N}'’]+/gu), (m) => ({
				from: m.index!,
				to: m.index! + m[0].length,
				tag: 'other' as const
			}));

		for (const tagger of [undefined, otherTagger]) {
			expect(terminalAtEnd('When a sentence finishes, it keeps pace', tagger)).toBe('.');
			expect(terminalAtEnd('Where in the world is Carmen', tagger)).toBe('?');
			expect(terminalAtEnd('When, if ever, does this happen', tagger)).toBe('?');
			expect(terminalAtEnd('When exactly did the build fail', tagger)).toBe('?');
			expect(terminalAtEnd('When in doubt, do the simplest thing', tagger)).toBe('.');
			expect(terminalAtEnd('When in doubt, do you call me', tagger)).toBe('?');
			expect(terminalAtEnd("When in doubt, don't break the build", tagger)).toBe('.');
			expect(terminalAtEnd('When `foo` is nil, return early', tagger)).toBe('.');
		}
	});
});
