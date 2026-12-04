import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import {
	CITATION_LOCATOR_LABELS,
	CITATION_STYLES,
	CITATION_STYLE_IDS,
	citationStyleInfo,
	cslDateFromString,
	cslDateToString,
	describeSource,
	renderCitations,
	suggestSourceId,
	type CiteItem,
	type CitationStyleId,
	type CslItem
} from '../extensions/document-structure/citation-styles.js';
import { normalizeCslItem, parseSources, SOURCE_FORMATS, type SourceFormat } from '../extensions/document-structure/citation-import.js';
import {
	applyPandocCitations,
	citationCounts,
	findDocumentPandocCitations,
	getBibliographies,
	getCitations,
	getCitationSources,
	getCitationStyle
} from '../extensions/document-structure/citations.js';
import { getFootnotes } from '../extensions/document-structure/footnotes.js';
import type { AgentTool } from '../tools/registry.js';
import { checkInline, checkPosition, knownIds, runAt } from './documentStructureTools.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

type Range = { from: number; to: number };

const SOURCE_TYPES = [
	'article-journal',
	'article-magazine',
	'article-newspaper',
	'book',
	'chapter',
	'paper-conference',
	'report',
	'thesis',
	'webpage',
	'document'
] as const;

const NAME = {
	type: 'object',
	description: 'A person ({"family": "Smith", "given": "Jane"}) or an organisation ({"literal": "World Health Organization"}).',
	properties: {
		family: { type: 'string', minLength: 1, maxLength: 200, description: 'Family name (surname), with particles such as "van".' },
		given: { type: 'string', maxLength: 200, description: 'Given names or initials.' },
		literal: { type: 'string', minLength: 1, maxLength: 300, description: 'A name that is not split, e.g. an organisation.' }
	},
	additionalProperties: false
} as const;

const DATE = (what: string) => ({ type: 'string', pattern: '^\\d{4}(-\\d{1,2}(-\\d{1,2})?)?$', description: `${what}: "YYYY", "YYYY-MM" or "YYYY-MM-DD".` }) as const;

/** CSL-JSON fields, as the source tools take them (dates as strings). */
const SOURCE_FIELDS = {
	type: { type: 'string', enum: [...SOURCE_TYPES], description: 'Kind of source (CSL type). Use "document" when none fits.' },
	title: { type: 'string', minLength: 1, maxLength: 1000, description: 'Title of the work, as published (with any subtitle after a colon).' },
	author: { type: 'array', maxItems: 100, items: NAME, description: 'Authors, in order.' },
	editor: { type: 'array', maxItems: 50, items: NAME, description: 'Editors (of the book a chapter is in).' },
	issued: DATE('Publication date'),
	accessed: DATE('When a web page was read'),
	'container-title': { type: 'string', maxLength: 1000, description: 'Journal, book (for a chapter), proceedings, newspaper or website name.' },
	volume: { type: 'string', maxLength: 50, description: 'Volume number.' },
	issue: { type: 'string', maxLength: 50, description: 'Issue number.' },
	page: { type: 'string', maxLength: 50, description: 'Page range of an article or chapter, e.g. "45-67".' },
	publisher: { type: 'string', maxLength: 300, description: 'Publisher, institution or university.' },
	'publisher-place': { type: 'string', maxLength: 300, description: 'City of publication.' },
	edition: { type: 'string', maxLength: 50, description: 'Edition number, e.g. "2".' },
	genre: { type: 'string', maxLength: 200, description: 'Kind of thesis or report, e.g. "Doctoral dissertation".' },
	URL: { type: 'string', maxLength: 2000, description: 'Web address.' },
	DOI: { type: 'string', maxLength: 300, description: 'DOI, e.g. "10.1000/xyz123" (without https://doi.org/).' }
} as const;

const SOURCE_ID = {
	type: 'string',
	minLength: 1,
	maxLength: 100,
	pattern: '^[A-Za-z0-9_:.+-]+$',
	description: 'Source id (citation key, as in Pandoc `@key`), from list_sources or add_source.'
} as const;

const CITE_ITEM = {
	type: 'object',
	properties: {
		id: SOURCE_ID,
		locator: { type: 'string', minLength: 1, maxLength: 50, description: 'Where in the source, e.g. "4" or "12-14". Omit to cite the whole work.' },
		label: { type: 'string', enum: [...CITATION_LOCATOR_LABELS], description: 'What the locator counts (default "page").' },
		prefix: { type: 'string', maxLength: 100, description: 'Words before this source, e.g. "see" or "cf.".' },
		suffix: { type: 'string', maxLength: 200, description: 'Words after this source, e.g. "for a review".' }
	},
	required: ['id'],
	additionalProperties: false
} as const;

const STYLE = {
	type: 'string',
	enum: [...CITATION_STYLE_IDS],
	description: `Citation style: ${CITATION_STYLES.map((s) => `"${s.id}" (${s.name})`).join(', ')}.`
} as const;

/** Tool arguments to a CSL item (dates parsed). */
function toCsl(id: string, fields: Record<string, any>): CslItem {
	const item: Record<string, unknown> = { id };
	for (const [key, value] of Object.entries(fields)) {
		if (value === undefined) continue;
		item[key] = key === 'issued' || key === 'accessed' ? cslDateFromString(value) : value;
	}
	const normalized = normalizeCslItem(item);
	if (!normalized) throw new Error('A source needs a "title" or an "author".');
	return normalized;
}

/** A CSL item for the agent (dates as strings). */
function fromCsl(item: CslItem): Record<string, unknown> {
	const out: Record<string, unknown> = { ...item };
	for (const key of ['issued', 'accessed']) if (item[key]) out[key] = cslDateToString(item[key] as any);
	return out;
}

function checkName(names: Array<Record<string, string>> | undefined, field: string) {
	(names ?? []).forEach((n, i) => {
		if (!n.family && !n.literal) throw new Error(`"${field}[${i}]" needs "family" (a person) or "literal" (an organisation).`);
	});
}

/**
 * Source, citation and bibliography tools for a rich-text editor with the
 * citations extension (`createRichTextPreset({ citations: true })`).
 * `createRichTextToolProvider` adds them.
 */
export function createCitationTools(editor: () => Editor, changed: (ranges: Range[]) => void): { read: () => AgentTool[]; write: () => AgentTool[] } {
	const has = () => !!editor().schema.nodes.citation;
	const doc = () => editor().state.doc;
	const sources = () => getCitationSources(doc());
	const findSource = (id: string) => {
		const found = sources().find((s) => s.id === id);
		if (!found) throw new Error(`No source with id "${id}". ${knownIds(sources().map((s) => s.id), 'source')} Call list_sources, or add_source first.`);
		return found;
	};
	const entryFor = (id: string) => renderCitations(sources(), [], getCitationStyle(doc()), { includeUncited: true }).bibliography.find((e) => e.id === id)?.text ?? '';
	const setStore = (next: CslItem[]) =>
		runAt(editor(), null, (c) =>
			c.command(({ tr }) => {
				tr.setDocAttribute('citationSources', next);
				return true;
			})
		);
	/** A citation's anchor: its position in the text, or its footnote reference's. */
	const anchors = () => {
		const refs = new Map(getFootnotes(doc()).map((f) => [f.id, f.referencePos]));
		return getCitations(doc()).map((c) => ({ ...c, anchor: c.footnoteId ? refs.get(c.footnoteId) ?? c.pos : c.pos }));
	};
	const citationInfo = (c: ReturnType<typeof anchors>[number]) => ({
		pos: c.pos,
		sources: c.items,
		...(c.suppressAuthor ? { suppressAuthor: true } : {}),
		text: c.text,
		...(c.inNote ? { inNote: true, footnoteId: c.footnoteId, referencePos: c.anchor } : {}),
		...(c.missing.length ? { missing: c.missing } : {})
	});

	const listSources: AgentTool = {
		name: 'list_sources',
		title: 'List sources',
		description:
			'Lists the document\'s sources (the works it can cite) with their `id`, a short `description`, how many citations cite them (`citedBy`), their bibliography `entry` in the current style and their CSL-JSON `source` fields, plus the current `style`. Call before insert_citation, update_source or remove_source.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List sources', ...READ },
		handler: () => {
			const style = citationStyleInfo(getCitationStyle(doc()));
			const counts = citationCounts(doc());
			const entries = new Map(renderCitations(sources(), [], style.id, { includeUncited: true }).bibliography.map((e) => [e.id, e.text]));
			return {
				style: style.id,
				styleName: style.name,
				sources: sources().map((s) => ({ id: s.id, description: describeSource(s), citedBy: counts.get(s.id) ?? 0, entry: entries.get(s.id) ?? '', source: fromCsl(s) }))
			};
		}
	};

	const addSource: AgentTool = {
		name: 'add_source',
		title: 'Add a source',
		description:
			'Adds a work the document can cite (an article, book, chapter, web page, ...) from its details, as one undo step. Give the details as published; do not invent missing ones. Returns its `id` (a citation key like "smith2020", made from the first author and year unless you pass `id`) and its bibliography `entry` in the current style. Then cite it with insert_citation.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { ...SOURCE_ID, description: 'Citation key to use (default: first author\'s family name and year, e.g. "smith2020").' },
				...SOURCE_FIELDS
			},
			required: ['type', 'title'],
			additionalProperties: false
		},
		annotations: { title: 'Add a source', ...WRITE },
		handler: ({ id, ...fields }) => {
			checkName(fields.author, 'author');
			checkName(fields.editor, 'editor');
			const taken = new Set(sources().map((s) => s.id));
			if (id && taken.has(id)) throw new Error(`A source with id "${id}" already exists. Use update_source to change it, or pick another id.`);
			const item = toCsl(id ?? suggestSourceId(toCsl('x', fields), taken), fields);
			setStore([...sources(), item]);
			return { id: item.id, description: describeSource(item), entry: entryFor(item.id) };
		}
	};

	const updateSource: AgentTool = {
		name: 'update_source',
		title: 'Change a source',
		description:
			'Changes fields of the source `id`, as one undo step: each field given replaces the old value; an empty string or empty list removes it. Citations and bibliographies update. Returns the source and its new bibliography `entry`.',
		inputSchema: {
			type: 'object',
			properties: {
				id: SOURCE_ID,
				...Object.fromEntries(
					Object.entries(SOURCE_FIELDS).map(([k, v]) => [
						k,
						k === 'issued' || k === 'accessed' ? { type: 'string', pattern: '^(\\d{4}(-\\d{1,2}(-\\d{1,2})?)?)?$', description: `${v.description} Empty removes it.` } : v.type === 'string' && 'minLength' in v ? { ...v, minLength: 0 } : v
					])
				)
			},
			required: ['id'],
			additionalProperties: false
		},
		annotations: { title: 'Change a source', ...WRITE_IDEMPOTENT },
		handler: ({ id, ...fields }) => {
			const old = findSource(id);
			if (!Object.keys(fields).length) throw new Error('Pass at least one field to change.');
			if (fields.title === '') throw new Error('"title" can\'t be removed.');
			checkName(fields.author, 'author');
			checkName(fields.editor, 'editor');
			const merged: Record<string, unknown> = { ...fromCsl(old) };
			for (const [k, v] of Object.entries(fields)) {
				if (v === '' || (Array.isArray(v) && !v.length)) delete merged[k];
				else merged[k] = v;
			}
			delete merged.id;
			const item = toCsl(id, merged);
			setStore(sources().map((s) => (s.id === id ? item : s)));
			return { source: fromCsl(item), entry: entryFor(id) };
		}
	};

	const removeSource: AgentTool = {
		name: 'remove_source',
		title: 'Remove a source',
		description:
			'Removes the source `id`, as one undo step. Refuses while citations cite it: remove or change those first (list_citations gives their positions). Returns the removed source.',
		inputSchema: { type: 'object', properties: { id: SOURCE_ID }, required: ['id'], additionalProperties: false },
		annotations: { title: 'Remove a source', ...REMOVE },
		handler: ({ id }) => {
			const source = findSource(id);
			const cited = citationCounts(doc()).get(id) ?? 0;
			if (cited) throw new Error(`"${id}" is cited by ${cited} citation${cited === 1 ? '' : 's'}; remove or change ${cited === 1 ? 'it' : 'them'} first (list_citations).`);
			runAt(editor(), null, (c) => c.removeSource(id));
			return { removed: fromCsl(source) };
		}
	};

	const importSources: AgentTool = {
		name: 'import_sources',
		title: 'Import sources',
		description:
			'Adds sources exported from a reference manager (Zotero, Mendeley, EndNote, Google Scholar) as CSL-JSON, BibTeX or RIS text, as one undo step. Keeps their citation keys; an id already in the document is skipped, not overwritten. Returns the `added` sources (`id`, `description`), the `skipped` ids and `warnings` for entries that could not be read.',
		inputSchema: {
			type: 'object',
			properties: {
				format: { type: 'string', enum: [...SOURCE_FORMATS], description: 'Format of `data`: "csl-json", "bibtex" or "ris".' },
				data: { type: 'string', minLength: 1, maxLength: 2_000_000, description: 'The exported references, as text.' }
			},
			required: ['format', 'data'],
			additionalProperties: false
		},
		annotations: { title: 'Import sources', ...WRITE },
		handler: ({ format, data }) => {
			const { sources: parsed, warnings } = parseSources(data, format as SourceFormat);
			const taken = new Set(sources().map((s) => s.id));
			const added: CslItem[] = [];
			const skipped: string[] = [];
			for (const item of parsed) {
				if (!item.id) item.id = suggestSourceId(item, taken);
				if (taken.has(item.id)) {
					skipped.push(item.id);
					continue;
				}
				taken.add(item.id);
				added.push(item);
			}
			if (!added.length && !skipped.length) throw new Error(`No sources found in the ${format} data.${warnings.length ? ` ${warnings.join(' ')}` : ''}`);
			if (added.length) setStore([...sources(), ...added]);
			return { added: added.map((s) => ({ id: s.id, description: describeSource(s) })), skipped, warnings };
		}
	};

	const listCitationsTool: AgentTool = {
		name: 'list_citations',
		title: 'List citations',
		description:
			'Lists the citations in reading order: `pos`, the cited `sources` (`id`, `locator`, ...), the rendered `text`, whether it is in a footnote (`inNote`, `footnoteId`, `referencePos`) and `missing` source ids; plus the bibliographies (`pos`, `title`, `entries`) and the `style`. Use it to check every citation resolves.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List citations', ...READ },
		handler: () => ({
			style: getCitationStyle(doc()),
			citations: anchors().map(citationInfo),
			bibliographies: getBibliographies(doc()).map((b) => ({ pos: b.pos, title: b.title, includeUncited: b.includeUncited, entries: b.entries.map((e) => ({ id: e.id, text: e.number ? `${e.number} ${e.text}` : e.text })) }))
		})
	};

	const insertCitation: AgentTool = {
		name: 'insert_citation',
		title: 'Cite sources',
		description:
			'Inserts a citation of one or more sources at `at` (or the cursor), as one undo step: put it right after the claim it supports, before the full stop. It renders in the document\'s style ("(Smith, 2020, p. 4)", "[3]") and updates by itself; with a note style (Chicago notes) it goes into a new footnote. Returns its `pos`, rendered `text`, and footnote details for a note.',
		inputSchema: {
			type: 'object',
			properties: {
				at: { type: 'integer', minimum: 0, description: 'Document position inside a paragraph, heading or cell (e.g. a find_text match\'s `to`). Default: the cursor.' },
				sources: { type: 'array', minItems: 1, maxItems: 20, items: CITE_ITEM, description: 'Sources cited together, in order.' },
				suppressAuthor: { type: 'boolean', description: 'Leave the author out when the sentence already names them ("Smith (2020) shows ..."). Default false.' }
			},
			required: ['sources'],
			additionalProperties: false
		},
		annotations: { title: 'Cite sources', ...WRITE },
		handler: ({ at, sources: items, suppressAuthor }) => {
			const ed = editor();
			const pos: number = at ?? ed.state.selection.from;
			checkInline(ed, pos, 'citation');
			for (const it of items as CiteItem[]) findSource(it.id);
			if (!runAt(ed, { from: pos, to: pos }, (c) => c.insertCitation({ items, suppressAuthor: !!suppressAuthor }))) {
				throw new Error(`Couldn't insert a citation at ${pos}.`);
			}
			const inserted = anchors().find((c) => c.anchor === pos);
			if (!inserted) throw new Error('The citation was not inserted.');
			changed([{ from: pos, to: pos + 1 }]);
			return { citation: citationInfo(inserted) };
		}
	};

	const convertPandoc: AgentTool = {
		name: 'convert_pandoc_citations',
		title: 'Convert Pandoc citations',
		description:
			'Turns Pandoc citations written as text (from Markdown you inserted, pasted or imported) into live citations, as one undo step: `[@key]`, `[@key, p. 12]`, `[see @a, chap. 2; @b]`, `[-@key]` (no author) and a narrative `@key` ("@smith2020 argues" becomes "Smith (2020) argues"). Only known sources are converted: a bracketed citation naming an unknown key stays as text and is listed in `unconverted` with its `unknownKeys` (add_source or import_sources them, then call again); a bare `@name` that is not a source is left alone. Text in code is skipped. In a note style the new citations go into footnotes. Returns each `converted` citation (as written, its `sources` and the new citation: `pos`, rendered `text`, footnote details), `unconverted` and `unknownKeys`.',
		inputSchema: {
			type: 'object',
			properties: {
				from: { type: 'integer', minimum: 0, description: 'Start of the range to convert (a document position). Default: the start of the document.' },
				to: { type: 'integer', minimum: 0, description: 'End of the range to convert (a document position). Default: the end of the document.' }
			},
			additionalProperties: false
		},
		annotations: { title: 'Convert Pandoc citations', ...WRITE_IDEMPOTENT },
		handler: ({ from, to }) => {
			const ed = editor();
			if (from !== undefined) checkPosition(ed, from);
			if (to !== undefined) checkPosition(ed, to);
			if (from !== undefined && to !== undefined && from > to) throw new Error(`"from" (${from}) must not be after "to" (${to}).`);
			const matches = findDocumentPandocCitations(ed.state.doc, { from, to });
			const ready = matches.filter((m) => !m.unknown.length);
			const unconverted = matches.filter((m) => m.unknown.length).map((m) => ({ pos: m.from, text: m.text, unknownKeys: m.unknown }));
			const unknownKeys = [...new Set(unconverted.flatMap((u) => u.unknownKeys))];
			if (!matches.length) throw new Error(`No Pandoc citations ([@key, p. 4] or a narrative @key of a known source) ${from !== undefined || to !== undefined ? 'in that range' : 'in the document'}. Use insert_citation to cite a source directly.`);
			if (!ready.length) {
				throw new Error(`Nothing converted: ${unknownKeys.map((k) => `"${k}"`).join(', ')} ${unknownKeys.length === 1 ? 'is' : 'are'} not a source. ${knownIds(sources().map((s) => s.id), 'source')} Add ${unknownKeys.length === 1 ? 'it' : 'them'} with add_source or import_sources, then call again.`);
			}
			let positions: number[] = [];
			runAt(ed, null, (c) =>
				c.command(({ tr }) => {
					positions = applyPandocCitations(tr, ready);
					return positions.length > 0;
				})
			);
			const all = anchors();
			const converted = ready.map((m, i) => {
				const citation = all.find((c) => c.anchor === positions[i]);
				return { text: m.text, sources: m.items, ...(m.narrative ? { narrative: true } : {}), ...(citation ? { citation: citationInfo(citation) } : {}) };
			});
			changed(positions.map((p) => ({ from: p, to: p + 1 })));
			return { converted, unconverted, unknownKeys };
		}
	};

	const setStyle: AgentTool = {
		name: 'set_citation_style',
		title: 'Set the citation style',
		description:
			'Switches every citation and bibliography to `style`, as one undo step. Switching to a note style ("chicago-note") moves in-text citations into footnotes; switching back moves footnotes that only hold a citation back into the text. Returns the `style`, its bibliography title and the re-rendered citations.',
		inputSchema: { type: 'object', properties: { style: STYLE }, required: ['style'], additionalProperties: false },
		annotations: { title: 'Set the citation style', ...WRITE_IDEMPOTENT },
		handler: ({ style }) => {
			const ed = editor();
			const info = citationStyleInfo(style);
			const note = info.kind === 'note' && !ed.schema.nodes.footnoteReference;
			runAt(ed, null, (c) => c.setCitationStyle(style as CitationStyleId));
			return {
				style: info.id,
				name: info.name,
				bibliographyTitle: info.bibliographyTitle,
				citations: anchors().map(citationInfo),
				...(note ? { warning: 'This editor has no footnotes, so note citations read inline in parentheses.' } : {})
			};
		}
	};

	const insertBibliography: AgentTool = {
		name: 'insert_bibliography',
		title: 'Insert a bibliography',
		description:
			'Inserts a bibliography (reference list) at `at` (or the cursor; a position inside a paragraph splits it), usually at the end under its own heading, as one undo step. It lists the cited sources (or all with `includeUncited`) in the style\'s order and keeps itself up to date, so never edit its entries. Returns its `pos`, `title` and `entries`.',
		inputSchema: {
			type: 'object',
			properties: {
				at: { type: 'integer', minimum: 0, description: 'Document position (default: the cursor). Usually the end of the document.' },
				title: { type: 'string', maxLength: 200, description: 'Title shown above it (default the style\'s: "References", "Works Cited" or "Bibliography"). Empty for none, e.g. under your own heading.' },
				includeUncited: { type: 'boolean', description: 'List every source, not only cited ones. Default false.' }
			},
			additionalProperties: false
		},
		annotations: { title: 'Insert a bibliography', ...WRITE },
		handler: ({ at, title, includeUncited }) => {
			const ed = editor();
			const pos: number = at ?? ed.state.selection.from;
			checkPosition(ed, pos);
			const index = getBibliographies(ed.state.doc).filter((b) => b.pos < pos).length;
			const range = TextSelection.near(ed.state.doc.resolve(pos));
			if (!runAt(ed, { from: range.from, to: range.to }, (c) => c.insertBibliography({ title: title ?? null, includeUncited: !!includeUncited }))) {
				throw new Error(`Couldn't insert a bibliography at ${pos}.`);
			}
			const b = getBibliographies(ed.state.doc)[index];
			changed([{ from: b.pos, to: b.pos + 1 }]);
			return { bibliography: { pos: b.pos, title: b.title, includeUncited: b.includeUncited, entries: b.entries.map((e) => ({ id: e.id, text: e.number ? `${e.number} ${e.text}` : e.text })) } };
		}
	};

	return {
		read: () => (has() ? [listSources, listCitationsTool] : []),
		write: () => (has() ? [addSource, updateSource, removeSource, importSources, insertCitation, convertPandoc, setStyle, ...(editor().schema.nodes.bibliography ? [insertBibliography] : [])] : [])
	};
}
