import type { ChainedCommands, Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProsemirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { getBookmarks } from '../extensions/document-structure/bookmarks.js';
import { getCrossReferenceTargets, type CrossReferenceTarget } from '../extensions/document-structure/cross-reference.js';
import { getFootnotes } from '../extensions/document-structure/footnotes.js';
import {
	CAPTION_REFERENCE_FORMATS,
	captionNumberingOf,
	getCaptions,
	listOfCaptionsTitle,
	type CaptionInfo
} from '../extensions/document-structure/captions.js';
import type { AgentTool } from '../tools/registry.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const AT = {
	type: 'integer',
	minimum: 0,
	description: 'Document position inside a paragraph, heading or cell (from find_text or get_text `blocks`). Default: the cursor.'
} as const;

const TOC_LEVEL = (what: string, fallback: number) =>
	({ type: 'integer', minimum: 1, maximum: 6, description: `${what} heading level listed, 1 to 6 (default ${fallback}).` }) as const;

type Range = { from: number; to: number };

export function checkPosition(editor: Editor, at: number) {
	const size = editor.state.doc.content.size;
	if (at > size) throw new Error(`Position ${at} is outside the document (size ${size}).`);
}

/** Throws unless `at` is inside a block that holds text (where an inline node can go). */
export function checkInline(editor: Editor, at: number, what: string) {
	checkPosition(editor, at);
	if (!editor.state.doc.resolve(at).parent.inlineContent) {
		throw new Error(
			`Position ${at} is between blocks, so a ${what} can't go there. Use a position inside a paragraph, heading or cell (get_text {blocks: true} or find_text).`
		);
	}
}

/**
 * Runs `command` with the selection at `from..to` as one undo step of its own, then puts the
 * person's selection back where it was (mapped through the change). Returns false when the
 * command refused.
 */
export function runAt(editor: Editor, range: Range | null, command: (chain: ChainedCommands) => ChainedCommands): boolean {
	const { from, to } = editor.state.selection;
	let chain = editor.chain().command(({ tr }) => {
		closeHistory(tr);
		if (range) tr.setSelection(TextSelection.create(tr.doc, range.from, range.to));
		return true;
	});
	chain = command(chain).command(({ tr }) => {
		const a = tr.mapping.map(from, -1);
		const b = tr.mapping.map(to, 1);
		tr.setSelection(TextSelection.between(tr.doc.resolve(Math.min(a, b)), tr.doc.resolve(Math.max(a, b))));
		return true;
	});
	return chain.run();
}

function listFootnotes(doc: ProsemirrorNode) {
	return getFootnotes(doc).map((f) => ({ id: f.id, number: f.number, text: f.text, referencePos: f.referencePos }));
}

export function knownIds(ids: string[], what: string) {
	return ids.length ? `Known ${what} ids: ${ids.slice(0, 20).join(', ')}${ids.length > 20 ? ', ...' : ''}.` : `The document has no ${what}s.`;
}

function tablesOfContents(doc: ProsemirrorNode) {
	const found: Array<{ pos: number; title: string; minLevel: number; maxLevel: number; entries: Array<{ id: string | null; level: number; text: string }> }> = [];
	doc.descendants((node, pos) => {
		if (node.type.name !== 'tableOfContents') return !node.isTextblock;
		found.push({
			pos,
			title: node.attrs.title,
			minLevel: node.attrs.minLevel,
			maxLevel: node.attrs.maxLevel,
			entries: (node.attrs.entries ?? []).map((e: any) => ({ id: e.id, level: e.level, text: e.text }))
		});
		return false;
	});
	return found;
}

function checkLevels(minLevel: number, maxLevel: number) {
	if (minLevel > maxLevel) throw new Error(`"minLevel" (${minLevel}) must not be above "maxLevel" (${maxLevel}).`);
}

function targetInfo(t: CrossReferenceTarget) {
	return {
		type: t.type,
		id: t.id,
		name: t.name,
		text: t.text,
		...(t.level !== undefined ? { level: t.level } : {}),
		...(t.caption ? { label: t.caption.label, number: t.caption.number, captionText: t.caption.text } : {})
	};
}

function captionInfo(c: CaptionInfo) {
	return { id: c.id, label: c.label, number: c.number, text: c.text, pos: c.pos, ...(c.deleted ? { deleted: true } : {}) };
}

function listsOfCaptions(doc: ProsemirrorNode) {
	const found: Array<{ pos: number; label: string; title: string; entries: Array<{ id: string; number: string; text: string }> }> = [];
	doc.descendants((node, pos) => {
		if (node.type.name !== 'listOfCaptions') return !node.isTextblock;
		found.push({ pos, label: node.attrs.label, title: node.attrs.title ?? listOfCaptionsTitle(node.attrs.label), entries: node.attrs.entries ?? [] });
		return false;
	});
	return found;
}

const CAPTION_LABEL = {
	type: 'string',
	minLength: 1,
	maxLength: 40,
	description: 'Caption label, e.g. "Figure", "Table", "Equation" or your own (each label is numbered separately). Default "Figure".'
} as const;

/**
 * Footnote, bookmark, cross-reference and table-of-contents tools for a rich-text editor whose
 * schema has those extensions (`createRichTextPreset({ footnotes, bookmarks, crossReferences,
 * tableOfContents })`). Each tool is only listed when its extension is installed.
 * `createRichTextToolProvider` adds them. `changed` is told which ranges a write tool changed,
 * so the agent's caret can show them.
 */
export function createDocumentStructureTools(
	editor: () => Editor,
	changed: (ranges: Range[]) => void
): { read: () => AgentTool[]; write: () => AgentTool[] } {
	const has = {
		footnotes: () => !!editor().schema.nodes.footnoteReference && !!editor().schema.nodes.footnote,
		bookmarks: () => !!editor().schema.marks.bookmark,
		crossReferences: () => !!editor().schema.nodes.crossReference,
		toc: () => !!editor().schema.nodes.tableOfContents,
		captions: () => !!editor().schema.nodes.caption,
		listOfCaptions: () => !!editor().schema.nodes.listOfCaptions
	};
	const numbering = () => captionNumberingOf(editor().extensionManager.extensions);
	const captions = () => getCaptions(editor().state.doc, numbering());
	const findCaption = (id: string) => {
		const all = captions();
		const found = all.find((c) => c.id === id);
		if (!found) throw new Error(`No caption with id "${id}". ${knownIds(all.map((c) => c.id), 'caption')} Call list_captions.`);
		return found;
	};
	const checkLabel = (label: unknown) => {
		const text = typeof label === 'string' ? label.trim() : '';
		if (!text) throw new Error('"label" must not be empty; use "Figure", "Table", "Equation" or your own label.');
		if (/[^\p{L}\p{N} _-]/u.test(text)) throw new Error(`"label" may only hold letters, digits, spaces, "_" and "-"; got "${text}".`);
		return text;
	};
	const headingTypes = () =>
		(editor().extensionManager.extensions.find((e) => e.name === 'crossReference')?.options?.headingTypes as string[] | undefined) ?? [
			'heading'
		];
	const findFootnote = (id: string) => {
		const footnotes = listFootnotes(editor().state.doc);
		const footnote = footnotes.find((f) => f.id === id);
		if (!footnote) throw new Error(`No footnote with id "${id}". ${knownIds(footnotes.map((f) => f.id), 'footnote')} Call list_footnotes.`);
		return footnote;
	};

	// ---- Footnotes --------------------------------------------------------------------------

	const listFootnotesTool: AgentTool = {
		name: 'list_footnotes',
		title: 'List footnotes',
		description:
			'Lists the footnotes in reference order: `id`, `number` (1-based, as shown), `text` (paragraphs joined by blank lines) and `referencePos` (the position of its number in the text). Call before update_footnote or remove_footnote.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List footnotes', ...READ },
		handler: () => ({ footnotes: listFootnotes(editor().state.doc) })
	};

	const insertFootnote: AgentTool = {
		name: 'insert_footnote',
		title: 'Insert a footnote',
		description:
			'Inserts a numbered footnote reference at `at` (or the cursor) with the footnote `text`, as one undo step. Footnotes renumber themselves in document order. Returns the new footnote (`id`, `number`, `text`, `referencePos`).',
		inputSchema: {
			type: 'object',
			properties: {
				at: AT,
				text: { type: 'string', minLength: 1, description: 'Footnote text (plain text; a blank line starts a new paragraph).' }
			},
			required: ['text'],
			additionalProperties: false
		},
		annotations: { title: 'Insert a footnote', ...WRITE },
		handler: ({ at, text }) => {
			const ed = editor();
			const pos: number = at ?? ed.state.selection.from;
			checkInline(ed, pos, 'footnote');
			const before = new Set(listFootnotes(ed.state.doc).map((f) => f.id));
			if (!runAt(ed, { from: pos, to: pos }, (c) => c.insertFootnote({ content: text, focusContent: false }))) {
				throw new Error(`A footnote can't go at position ${pos} (footnotes can't contain footnotes). Use a position in the body text.`);
			}
			const footnote = listFootnotes(ed.state.doc).find((f) => !before.has(f.id))!;
			changed([{ from: footnote.referencePos, to: footnote.referencePos + 1 }]);
			return { footnote };
		}
	};

	const updateFootnote: AgentTool = {
		name: 'update_footnote',
		title: 'Change a footnote',
		description: "Replaces a footnote's text by `footnoteId` (from list_footnotes), as one undo step. Returns the footnote as it is now.",
		inputSchema: {
			type: 'object',
			properties: {
				footnoteId: { type: 'string', minLength: 1, description: 'Footnote id from list_footnotes or insert_footnote.' },
				text: { type: 'string', description: 'New footnote text (plain text; a blank line starts a new paragraph).' }
			},
			required: ['footnoteId', 'text'],
			additionalProperties: false
		},
		annotations: { title: 'Change a footnote', ...WRITE_IDEMPOTENT },
		handler: ({ footnoteId, text }) => {
			const ed = editor();
			findFootnote(footnoteId);
			if (!runAt(ed, null, (c) => c.updateFootnote(footnoteId, text))) {
				throw new Error(`Footnote "${footnoteId}" has a reference but no footnote text to change.`);
			}
			return { footnote: findFootnote(footnoteId) };
		}
	};

	const removeFootnote: AgentTool = {
		name: 'remove_footnote',
		title: 'Remove a footnote',
		description:
			'Removes a footnote and its reference number from the text by `footnoteId`, as one undo step. The others renumber. Returns the removed footnote and the footnotes left.',
		inputSchema: {
			type: 'object',
			properties: { footnoteId: { type: 'string', minLength: 1, description: 'Footnote id from list_footnotes.' } },
			required: ['footnoteId'],
			additionalProperties: false
		},
		annotations: { title: 'Remove a footnote', ...REMOVE },
		handler: ({ footnoteId }) => {
			const ed = editor();
			const removed = findFootnote(footnoteId);
			runAt(ed, null, (c) => c.deleteFootnote(footnoteId));
			return { removed, footnotes: listFootnotes(ed.state.doc) };
		}
	};

	// ---- Bookmarks --------------------------------------------------------------------------

	const listBookmarksTool: AgentTool = {
		name: 'list_bookmarks',
		title: 'List bookmarks',
		description:
			'Lists the named bookmarks: `id`, `name`, the bookmarked `text` and its `from` / `to` positions. Cross-references point at a bookmark by id.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List bookmarks', ...READ },
		handler: () => ({ bookmarks: getBookmarks(editor().state.doc) })
	};

	const addBookmark: AgentTool = {
		name: 'add_bookmark',
		title: 'Bookmark text',
		description:
			'Names the text between `from` and `to` (from find_text) as a bookmark, as one undo step. A name that already exists moves that bookmark (its id stays, so cross-references follow it). Returns the bookmark (`id`, `name`, `text`, `from`, `to`) and `moved`.',
		inputSchema: {
			type: 'object',
			properties: {
				from: { type: 'integer', minimum: 0, description: 'Start document position of the text to bookmark.' },
				to: { type: 'integer', minimum: 0, description: 'End document position (after `from`).' },
				name: { type: 'string', minLength: 1, maxLength: 200, description: 'Bookmark name, e.g. "Method" or "fig-results".' }
			},
			required: ['from', 'to', 'name'],
			additionalProperties: false
		},
		annotations: { title: 'Bookmark text', ...WRITE_IDEMPOTENT },
		handler: ({ from, to, name }) => {
			const ed = editor();
			checkPosition(ed, to);
			if (from >= to) throw new Error(`"from" (${from}) must be before "to" (${to}): a bookmark needs some text.`);
			if (!ed.state.doc.textBetween(from, to).trim()) {
				throw new Error(`There is no text between ${from} and ${to} to bookmark. Take positions from find_text.`);
			}
			const moved = getBookmarks(ed.state.doc).some((b) => b.name === name);
			if (!runAt(ed, { from, to }, (c) => c.setBookmark({ name }))) throw new Error(`Couldn't bookmark ${from}..${to}.`);
			const bookmark = getBookmarks(ed.state.doc).find((b) => b.name === name)!;
			changed([{ from: bookmark.from, to: bookmark.to }]);
			return { bookmark, moved };
		}
	};

	const removeBookmark: AgentTool = {
		name: 'remove_bookmark',
		title: 'Remove a bookmark',
		description:
			'Removes a bookmark by `bookmarkId` (the text stays), as one undo step. Cross-references to it show as broken. Returns the removed bookmark and how many cross-references now point nowhere.',
		inputSchema: {
			type: 'object',
			properties: { bookmarkId: { type: 'string', minLength: 1, description: 'Bookmark id from list_bookmarks.' } },
			required: ['bookmarkId'],
			additionalProperties: false
		},
		annotations: { title: 'Remove a bookmark', ...REMOVE },
		handler: ({ bookmarkId }) => {
			const ed = editor();
			const bookmarks = getBookmarks(ed.state.doc);
			const removed = bookmarks.find((b) => b.id === bookmarkId);
			if (!removed) throw new Error(`No bookmark with id "${bookmarkId}". ${knownIds(bookmarks.map((b) => b.id), 'bookmark')} Call list_bookmarks.`);
			runAt(ed, null, (c) => c.removeBookmark(bookmarkId));
			let broken = 0;
			ed.state.doc.descendants((node) => {
				if (node.type.name === 'crossReference' && node.attrs.targetId === bookmarkId) broken++;
			});
			return { removed, brokenCrossReferences: broken };
		}
	};

	// ---- Cross-references -------------------------------------------------------------------

	const listTargets: AgentTool = {
		name: 'list_cross_reference_targets',
		title: 'List cross-reference targets',
		description:
			'Lists what a cross-reference can point to: headings (`type: "heading"`, with `level`), bookmarks (`type: "bookmark"`) and captions (`type: "caption"`, with `label`, `number` and `captionText`), each with `id`, `name` and current `text`, plus the cross-references already in the document (`pos`, `targetType`, `targetId`, `text`, `broken`). Call before insert_cross_reference.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List cross-reference targets', ...READ },
		handler: () => {
			const { doc } = editor().state;
			const references: Array<{ pos: number; targetType: string; targetId: string; text: string; broken: boolean }> = [];
			doc.descendants((node, pos) => {
				if (node.type.name === 'crossReference') {
					references.push({ pos, targetType: node.attrs.targetType, targetId: node.attrs.targetId, text: node.attrs.label ?? '', broken: !!node.attrs.broken });
				}
			});
			return { targets: getCrossReferenceTargets(doc, headingTypes(), numbering()).map(targetInfo), references };
		}
	};

	const insertCrossReference: AgentTool = {
		name: 'insert_cross_reference',
		title: 'Insert a cross-reference',
		description:
			'Inserts a live reference to a heading, bookmark or caption at `at` (or the cursor), as one undo step. It shows the heading\'s or bookmark\'s current text, or the caption\'s "Figure 3" (see `format`), and follows renames and renumbering. Returns the reference (`pos`, `targetType`, `targetId`, `text`).',
		inputSchema: {
			type: 'object',
			properties: {
				at: AT,
				targetId: { type: 'string', minLength: 1, description: 'Target id from list_cross_reference_targets.' },
				targetType: {
					type: 'string',
					enum: ['heading', 'bookmark', 'caption'],
					description: 'The target kind; only needed when two targets share the id (default: whichever has it).'
				},
				format: {
					type: 'string',
					enum: [...CAPTION_REFERENCE_FORMATS],
					description: 'Captions only: "labelNumber" shows "Figure 3" (default), "number" shows "3", "text" shows the caption\'s text.'
				}
			},
			required: ['targetId'],
			additionalProperties: false
		},
		annotations: { title: 'Insert a cross-reference', ...WRITE },
		handler: ({ at, targetId, targetType, format }) => {
			const ed = editor();
			const targets = getCrossReferenceTargets(ed.state.doc, headingTypes(), numbering());
			const target = targets.find((t) => t.id === targetId && (!targetType || t.type === targetType));
			if (!target) {
				if (!ed.schema.marks.bookmark && targetType === 'bookmark') throw new Error('This document has no bookmarks extension; reference a heading instead.');
				if (!ed.schema.nodes.caption && targetType === 'caption') throw new Error('This document has no captions extension; reference a heading instead.');
				throw new Error(`No ${targetType ?? (ed.schema.nodes.caption ? 'heading, bookmark or caption' : 'heading or bookmark')} with id "${targetId}". ${knownIds(targets.map((t) => t.id), 'target')} Call list_cross_reference_targets.`);
			}
			const pos: number = at ?? ed.state.selection.from;
			checkInline(ed, pos, 'cross-reference');
			if (format !== undefined && target.type !== 'caption') throw new Error(`"format" only applies to captions; "${targetId}" is a ${target.type}. Leave it out.`);
			if (!runAt(ed, { from: pos, to: pos }, (c) => c.insertCrossReference({ targetType: target.type, targetId: target.id, ...(format ? { format } : {}) }))) {
				throw new Error(`Couldn't insert a cross-reference at ${pos}.`);
			}
			changed([{ from: pos, to: pos + 1 }]);
			const inserted = ed.state.doc.nodeAt(pos);
			return { reference: { pos, targetType: target.type, targetId: target.id, text: inserted?.attrs.label ?? target.text } };
		}
	};

	// ---- Table of contents ------------------------------------------------------------------

	const listTocs: AgentTool = {
		name: 'list_tables_of_contents',
		title: 'List tables of contents',
		description:
			'Lists the tables of contents: `pos`, `title`, the heading levels they list (`minLevel`, `maxLevel`) and their current `entries` (heading `id`, `level`, `text`). Entries follow the headings by themselves. Call before update_table_of_contents.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List tables of contents', ...READ },
		handler: () => ({ tablesOfContents: tablesOfContents(editor().state.doc) })
	};

	const insertToc: AgentTool = {
		name: 'insert_table_of_contents',
		title: 'Insert a table of contents',
		description:
			'Inserts a linked table of contents block at `at` (or the cursor; a position inside a paragraph splits it), as one undo step. It lists the headings from `minLevel` to `maxLevel` and keeps itself up to date. Returns the new table of contents (`pos`, `title`, levels, `entries`).',
		inputSchema: {
			type: 'object',
			properties: {
				at: { type: 'integer', minimum: 0, description: 'Document position (default: the cursor). Usually just after the title.' },
				title: { type: 'string', maxLength: 200, description: 'Title shown above the list (default "Contents").' },
				minLevel: TOC_LEVEL('Highest', 1),
				maxLevel: TOC_LEVEL('Deepest', 3)
			},
			additionalProperties: false
		},
		annotations: { title: 'Insert a table of contents', ...WRITE },
		handler: ({ at, title, minLevel = 1, maxLevel = 3 }) => {
			const ed = editor();
			checkLevels(minLevel, maxLevel);
			const pos: number = at ?? ed.state.selection.from;
			checkPosition(ed, pos);
			const index = tablesOfContents(ed.state.doc).filter((t) => t.pos < pos).length;
			const range = TextSelection.near(ed.state.doc.resolve(pos));
			if (!runAt(ed, { from: range.from, to: range.to }, (c) => c.insertTableOfContents({ ...(title !== undefined ? { title } : {}), minLevel, maxLevel }))) {
				throw new Error(`Couldn't insert a table of contents at ${pos}.`);
			}
			const toc = tablesOfContents(ed.state.doc)[index];
			changed([{ from: toc.pos, to: toc.pos + 1 }]);
			return { tableOfContents: toc };
		}
	};

	const updateToc: AgentTool = {
		name: 'update_table_of_contents',
		title: 'Change a table of contents',
		description:
			'Changes the title or heading levels of the table of contents at `pos` (from list_tables_of_contents), as one undo step. Only what you pass changes. Returns it with its new `entries`.',
		inputSchema: {
			type: 'object',
			properties: {
				pos: { type: 'integer', minimum: 0, description: 'Position of the table of contents, from list_tables_of_contents.' },
				title: { type: 'string', maxLength: 200, description: 'New title.' },
				minLevel: { type: 'integer', minimum: 1, maximum: 6, description: 'Highest heading level listed, 1 to 6.' },
				maxLevel: { type: 'integer', minimum: 1, maximum: 6, description: 'Deepest heading level listed, 1 to 6.' }
			},
			required: ['pos'],
			additionalProperties: false
		},
		annotations: { title: 'Change a table of contents', ...WRITE_IDEMPOTENT },
		handler: ({ pos, ...changes }) => {
			const ed = editor();
			const tocs = tablesOfContents(ed.state.doc);
			const toc = tocs.find((t) => t.pos === pos);
			if (!toc) {
				throw new Error(
					`There is no table of contents at ${pos}. ${tocs.length ? `They are at ${tocs.map((t) => t.pos).join(', ')}.` : 'The document has none; use insert_table_of_contents.'}`
				);
			}
			checkLevels(changes.minLevel ?? toc.minLevel, changes.maxLevel ?? toc.maxLevel);
			const node = ed.state.doc.nodeAt(pos)!;
			runAt(ed, null, (c) =>
				c.command(({ tr }) => {
					tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...changes });
					return true;
				})
			);
			return { tableOfContents: tablesOfContents(ed.state.doc).find((t) => t.pos === pos) };
		}
	};

	// ---- Captions ---------------------------------------------------------------------------

	const listCaptionsTool: AgentTool = {
		name: 'list_captions',
		title: 'List captions',
		description:
			'Lists the numbered captions in document order: `id`, `label` ("Figure", "Table", ...), `number` ("3", or "2-3" when numbered by chapter), their own `text` and block `pos` (`deleted: true` for captions deleted under tracked changes, which are not numbered), plus the lists of figures (`pos`, `label`, `title`, `entries`). Numbers update by themselves. Call before insert_cross_reference to a caption or update_caption.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List captions', ...READ },
		handler: () => ({ captions: captions().map(captionInfo), listsOfCaptions: has.listOfCaptions() ? listsOfCaptions(editor().state.doc) : [] })
	};

	const addCaption: AgentTool = {
		name: 'add_caption',
		title: 'Add a caption',
		description:
			'Adds a numbered caption to the image, chart, table or other block at `at`, as one undo step: below it by default, above a table. The label and number ("Figure 3: ") are shown before `text` and renumber by themselves. Returns the caption (`id`, `label`, `number`, `text`, `pos`); pass its `id` to insert_cross_reference to refer to it.',
		inputSchema: {
			type: 'object',
			properties: {
				at: { type: 'integer', minimum: 0, description: 'Position of the block to caption, or any position inside it (from get_text `blocks` or find_text). Default: the cursor.' },
				label: CAPTION_LABEL,
				text: { type: 'string', maxLength: 2000, description: 'The caption\'s own text, without "Figure 3: " (e.g. "Revenue by region, 2024"). Default: empty.' },
				placement: { type: 'string', enum: ['above', 'below'], description: 'Where the caption goes: "below" (default for figures and charts) or "above" (default for tables).' }
			},
			additionalProperties: false
		},
		annotations: { title: 'Add a caption', ...WRITE },
		handler: ({ at, label, text, placement }) => {
			const ed = editor();
			const pos: number = at ?? ed.state.selection.from;
			checkPosition(ed, pos);
			const captionLabel = label === undefined ? 'Figure' : checkLabel(label);
			const before = new Set(captions().map((c) => c.id));
			if (!runAt(ed, null, (c) => c.insertCaption({ label: captionLabel, ...(text ? { text } : {}), ...(placement ? { placement } : {}), pos }))) {
				throw new Error(`Couldn't add a caption at ${pos}. Use the position of a block (get_text {blocks: true}).`);
			}
			const added = captions().find((c) => !before.has(c.id));
			if (!added) throw new Error('The caption was not added.');
			changed([{ from: added.pos, to: added.pos + (ed.state.doc.nodeAt(added.pos)?.nodeSize ?? 1) }]);
			return { caption: captionInfo(added) };
		}
	};

	const updateCaption: AgentTool = {
		name: 'update_caption',
		title: 'Change a caption',
		description:
			'Changes the caption `id`\'s own `text` and / or its `label` (which moves it to that label\'s numbering), as one undo step. Cross-references and lists of figures follow. Returns the caption with its new number.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', minLength: 1, description: 'Caption id from list_captions or add_caption.' },
				text: { type: 'string', maxLength: 2000, description: 'New caption text, without "Figure 3: ".' },
				label: CAPTION_LABEL
			},
			required: ['id'],
			additionalProperties: false
		},
		annotations: { title: 'Change a caption', ...WRITE_IDEMPOTENT },
		handler: ({ id, text, label }) => {
			const ed = editor();
			const caption = findCaption(id);
			if (text === undefined && label === undefined) throw new Error('Pass "text" and / or "label".');
			const newLabel = label === undefined ? undefined : checkLabel(label);
			runAt(ed, null, (c) =>
				c.command(({ tr }) => {
					const node = tr.doc.nodeAt(caption.pos)!;
					if (newLabel !== undefined) tr.setNodeMarkup(caption.pos, undefined, { ...node.attrs, label: newLabel });
					if (text !== undefined) {
						const start = caption.pos + 1;
						tr.replaceWith(start, start + node.content.size, text ? ed.schema.text(text) : []);
					}
					return true;
				})
			);
			const next = captions().find((c) => c.id === id)!;
			changed([{ from: next.pos, to: next.pos + (ed.state.doc.nodeAt(next.pos)?.nodeSize ?? 1) }]);
			return { caption: captionInfo(next) };
		}
	};

	const removeCaption: AgentTool = {
		name: 'remove_caption',
		title: 'Remove a caption',
		description:
			'Removes the caption `id`, as one undo step. Later captions with its label renumber; cross-references to it show as broken ("Error! Reference source not found."). Returns `removed` and how many cross-references broke.',
		inputSchema: {
			type: 'object',
			properties: { id: { type: 'string', minLength: 1, description: 'Caption id from list_captions.' } },
			required: ['id'],
			additionalProperties: false
		},
		annotations: { title: 'Remove a caption', ...REMOVE },
		handler: ({ id }) => {
			const ed = editor();
			const caption = findCaption(id);
			runAt(ed, null, (c) =>
				c.command(({ tr }) => {
					tr.delete(caption.pos, caption.pos + tr.doc.nodeAt(caption.pos)!.nodeSize);
					return true;
				})
			);
			let broken = 0;
			ed.state.doc.descendants((node) => {
				if (node.type.name === 'crossReference' && node.attrs.targetType === 'caption' && node.attrs.targetId === id) broken++;
			});
			return { removed: captionInfo(caption), brokenCrossReferences: broken };
		}
	};

	const insertListOfCaptions: AgentTool = {
		name: 'insert_list_of_captions',
		title: 'Insert a list of figures',
		description:
			'Inserts a linked list of one label\'s captions (a list of figures, of tables, ...) at `at` (or the cursor; a position inside a paragraph splits it), as one undo step. It keeps itself up to date. Returns it (`pos`, `label`, `title`, `entries`).',
		inputSchema: {
			type: 'object',
			properties: {
				at: { type: 'integer', minimum: 0, description: 'Document position (default: the cursor). Usually after the table of contents.' },
				label: { ...CAPTION_LABEL, description: 'Which captions to list: "Figure" (default), "Table", "Equation" or your own label.' },
				title: { type: 'string', maxLength: 200, description: 'Title shown above the list (default "List of Figures", "List of Tables", ...).' }
			},
			additionalProperties: false
		},
		annotations: { title: 'Insert a list of figures', ...WRITE },
		handler: ({ at, label, title }) => {
			const ed = editor();
			const captionLabel = label === undefined ? 'Figure' : checkLabel(label);
			const pos: number = at ?? ed.state.selection.from;
			checkPosition(ed, pos);
			const index = listsOfCaptions(ed.state.doc).filter((l) => l.pos < pos).length;
			const range = TextSelection.near(ed.state.doc.resolve(pos));
			if (!runAt(ed, { from: range.from, to: range.to }, (c) => c.insertListOfCaptions({ label: captionLabel, ...(title !== undefined ? { title } : {}) }))) {
				throw new Error(`Couldn't insert a list of figures at ${pos}.`);
			}
			const list = listsOfCaptions(ed.state.doc)[index];
			changed([{ from: list.pos, to: list.pos + 1 }]);
			return { listOfCaptions: list };
		}
	};

	return {
		read: () => [
			...(has.footnotes() ? [listFootnotesTool] : []),
			...(has.bookmarks() ? [listBookmarksTool] : []),
			...(has.crossReferences() ? [listTargets] : []),
			...(has.toc() ? [listTocs] : []),
			...(has.captions() ? [listCaptionsTool] : [])
		],
		write: () => [
			...(has.footnotes() ? [insertFootnote, updateFootnote, removeFootnote] : []),
			...(has.bookmarks() ? [addBookmark, removeBookmark] : []),
			...(has.crossReferences() ? [insertCrossReference] : []),
			...(has.toc() ? [insertToc, updateToc] : []),
			...(has.captions() ? [addCaption, updateCaption, removeCaption] : []),
			...(has.listOfCaptions() ? [insertListOfCaptions] : [])
		]
	};
}
