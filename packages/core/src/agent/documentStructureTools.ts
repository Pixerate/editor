import type { ChainedCommands, Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProsemirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { getBookmarks } from '../extensions/document-structure/bookmarks.js';
import { getCrossReferenceTargets, type CrossReferenceTarget } from '../extensions/document-structure/cross-reference.js';
import { getFootnotes } from '../extensions/document-structure/footnotes.js';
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

function checkPosition(editor: Editor, at: number) {
	const size = editor.state.doc.content.size;
	if (at > size) throw new Error(`Position ${at} is outside the document (size ${size}).`);
}

/** Throws unless `at` is inside a block that holds text (where an inline node can go). */
function checkInline(editor: Editor, at: number, what: string) {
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
function runAt(editor: Editor, range: Range | null, command: (chain: ChainedCommands) => ChainedCommands): boolean {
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

function knownIds(ids: string[], what: string) {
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
	return { type: t.type, id: t.id, name: t.name, text: t.text, ...(t.level !== undefined ? { level: t.level } : {}) };
}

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
		toc: () => !!editor().schema.nodes.tableOfContents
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
			'Lists what a cross-reference can point to: headings (`type: "heading"`, with `level`) and bookmarks (`type: "bookmark"`), each with `id`, `name` and current `text`, plus the cross-references already in the document (`pos`, `targetType`, `targetId`, `text`, `broken`). Call before insert_cross_reference.',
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
			return { targets: getCrossReferenceTargets(doc, headingTypes()).map(targetInfo), references };
		}
	};

	const insertCrossReference: AgentTool = {
		name: 'insert_cross_reference',
		title: 'Insert a cross-reference',
		description:
			'Inserts a live reference to a heading or bookmark at `at` (or the cursor), as one undo step. It shows the target\'s current text and follows renames. Returns the reference (`pos`, `targetType`, `targetId`, `text`).',
		inputSchema: {
			type: 'object',
			properties: {
				at: AT,
				targetId: { type: 'string', minLength: 1, description: 'Target id from list_cross_reference_targets.' },
				targetType: {
					type: 'string',
					enum: ['heading', 'bookmark'],
					description: 'The target kind; only needed when a heading and a bookmark share the id (default: whichever has it).'
				}
			},
			required: ['targetId'],
			additionalProperties: false
		},
		annotations: { title: 'Insert a cross-reference', ...WRITE },
		handler: ({ at, targetId, targetType }) => {
			const ed = editor();
			const targets = getCrossReferenceTargets(ed.state.doc, headingTypes());
			const target = targets.find((t) => t.id === targetId && (!targetType || t.type === targetType));
			if (!target) {
				if (!ed.schema.marks.bookmark && targetType === 'bookmark') throw new Error('This document has no bookmarks extension; reference a heading instead.');
				throw new Error(`No ${targetType ?? 'heading or bookmark'} with id "${targetId}". ${knownIds(targets.map((t) => t.id), 'target')} Call list_cross_reference_targets.`);
			}
			const pos: number = at ?? ed.state.selection.from;
			checkInline(ed, pos, 'cross-reference');
			if (!runAt(ed, { from: pos, to: pos }, (c) => c.insertCrossReference({ targetType: target.type, targetId: target.id }))) {
				throw new Error(`Couldn't insert a cross-reference at ${pos}.`);
			}
			changed([{ from: pos, to: pos + 1 }]);
			return { reference: { pos, targetType: target.type, targetId: target.id, text: target.text } };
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

	return {
		read: () => [
			...(has.footnotes() ? [listFootnotesTool] : []),
			...(has.bookmarks() ? [listBookmarksTool] : []),
			...(has.crossReferences() ? [listTargets] : []),
			...(has.toc() ? [listTocs] : [])
		],
		write: () => [
			...(has.footnotes() ? [insertFootnote, updateFootnote, removeFootnote] : []),
			...(has.bookmarks() ? [addBookmark, removeBookmark] : []),
			...(has.crossReferences() ? [insertCrossReference] : []),
			...(has.toc() ? [insertToc, updateToc] : [])
		]
	};
}
