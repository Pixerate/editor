import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { getInlineStickerNodes } from '../extensions/inline-sticker.js';
import type { AgentTool } from '../tools/registry.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;

const SHORTCODE = /^:[a-z][a-z0-9-]*:$/;
const MIN_SIZE = 8;
const MAX_SIZE = 512;

type Range = { from: number; to: number };

function knownPositions(editor: Editor) {
	const stickers = getInlineStickerNodes(editor);
	return stickers.length
		? `Inline stickers are at ${stickers
				.slice(0, 20)
				.map((s) => s.pos)
				.join(', ')}${stickers.length > 20 ? ', ...' : ''}.`
		: 'The document has no inline stickers.';
}

/**
 * `list_inline_stickers`, `insert_inline_sticker` and `remove_inline_sticker` for a rich-text
 * editor whose schema has the `inlineSticker` node (`InlineSticker`, or
 * `createRichTextPreset({ inlineStickers: true })`). Listed only when the node is installed;
 * `createRichTextToolProvider` adds them. `changed` is told which range a write changed, so
 * the agent's caret can show it.
 */
export function createInlineStickerTools(
	editor: () => Editor,
	changed: (ranges: Range[]) => void
): { read: () => AgentTool[]; write: () => AgentTool[] } {
	const installed = () => !!editor().schema.nodes.inlineSticker;

	const listInlineStickers: AgentTool = {
		name: 'list_inline_stickers',
		title: 'List inline stickers',
		description:
			'Lists the inline stickers in the text in document order: `pos` (its document position), `id`, `shortcode` (how it reads as plain text, e.g. `:star:`), `label` (or null) and `size` in px. Call before remove_inline_sticker.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false },
		annotations: { title: 'List inline stickers', ...READ },
		handler: () => ({ stickers: getInlineStickerNodes(editor()) })
	};

	const insertInlineSticker: AgentTool = {
		name: 'insert_inline_sticker',
		title: 'Insert an inline sticker',
		description:
			'Inserts a sticker inline in the text, like an emoji, at `at` (or the cursor), as one undo step. It reads as its `shortcode` in plain text. ' +
			'Use a sticker id from find_stickers or the host app. Returns the new sticker (`pos`, `id`, `shortcode`, `label`, `size`). ' +
			'For a free-standing sticker on a canvas, image or vector drawing, use insert_sticker instead.',
		inputSchema: {
			type: 'object',
			properties: {
				id: { type: 'string', minLength: 1, description: 'Sticker id or ref the host app resolves to a graphic (e.g. from find_stickers).' },
				shortcode: {
					type: 'string',
					pattern: SHORTCODE.source,
					description:
						'Plain-text form, lowercase letters, digits and hyphens between colons, e.g. `:party-popper:`. Default: `:<id>:`, which needs an id of that form.'
				},
				label: { type: 'string', minLength: 1, description: 'Accessible name read by screen readers, e.g. "Party popper". Default: none (the shortcode is read).' },
				size: {
					type: 'integer',
					minimum: MIN_SIZE,
					maximum: MAX_SIZE,
					description: `Rendered size in px, ${MIN_SIZE} to ${MAX_SIZE}. Default: the editor's sticker size (usually 24).`
				},
				at: {
					type: 'integer',
					minimum: 0,
					description: 'Document position inside a paragraph, heading or cell (from find_text or get_text `blocks`). Default: the cursor.'
				}
			},
			required: ['id'],
			additionalProperties: false
		},
		annotations: { title: 'Insert an inline sticker', ...WRITE },
		handler: ({ id, shortcode, label, size, at }) => {
			const ed = editor();
			const code: string = shortcode ?? `:${id}:`;
			if (!SHORTCODE.test(code)) {
				throw new Error(
					`"${code}" is not a valid shortcode: use lowercase letters, digits and hyphens between colons, e.g. ":party-popper:". Pass \`shortcode\` when the id has other characters.`
				);
			}
			const pos: number = at ?? ed.state.selection.from;
			const docSize = ed.state.doc.content.size;
			if (pos > docSize) throw new Error(`Position ${pos} is outside the document (size ${docSize}).`);
			const $pos = ed.state.doc.resolve(pos);
			const type = ed.schema.nodes.inlineSticker;
			if (!$pos.parent.inlineContent || !$pos.parent.canReplaceWith($pos.index(), $pos.index(), type)) {
				throw new Error(
					`An inline sticker can't go at position ${pos}. Use a position inside a paragraph, heading or cell (get_text {blocks: true} or find_text).`
				);
			}
			const tr = ed.state.tr;
			closeHistory(tr);
			tr.insert(pos, type.create({ id, shortcode: code, label: label ?? null, size: size ?? null }));
			ed.view.dispatch(tr);
			changed([{ from: pos, to: pos + 1 }]);
			const sticker = getInlineStickerNodes(ed).find((s) => s.pos === pos)!;
			return { sticker };
		}
	};

	const removeInlineSticker: AgentTool = {
		name: 'remove_inline_sticker',
		title: 'Remove an inline sticker',
		description:
			'Removes the inline sticker at `pos` (from list_inline_stickers), as one undo step. Returns the removed sticker and the stickers left (positions after it move back by one).',
		inputSchema: {
			type: 'object',
			properties: { pos: { type: 'integer', minimum: 0, description: 'Position of the sticker, from list_inline_stickers.' } },
			required: ['pos'],
			additionalProperties: false
		},
		annotations: { title: 'Remove an inline sticker', ...REMOVE },
		handler: ({ pos }) => {
			const ed = editor();
			const removed = getInlineStickerNodes(ed).find((s) => s.pos === pos);
			if (!removed) throw new Error(`No inline sticker at position ${pos}. ${knownPositions(ed)} Call list_inline_stickers.`);
			const tr = ed.state.tr;
			closeHistory(tr);
			tr.delete(pos, pos + 1);
			ed.view.dispatch(tr);
			changed([{ from: pos, to: pos }]);
			return { removed, stickers: getInlineStickerNodes(ed) };
		}
	};

	return {
		read: () => (installed() ? [listInlineStickers] : []),
		write: () => (installed() ? [insertInlineSticker, removeInlineSticker] : [])
	};
}
