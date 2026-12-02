// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { createRichTextPreset, getInlineStickerNodes } from '../src';
import { ToolRegistry, createRichTextToolProvider } from '../src/agent';

const editors: Editor[] = [];
afterEach(() => {
	for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
});

function setup(options: { inlineStickers?: boolean | { size: number }; content?: string } = {}) {
	const editor = new Editor({
		extensions: createRichTextPreset({ inlineStickers: options.inlineStickers ?? true }),
		content: options.content ?? '<p>Hello world</p>'
	});
	editors.push(editor);
	const registry = new ToolRegistry();
	registry.register(createRichTextToolProvider(editor, { id: 'doc' }));
	const call = (name: string, args: Record<string, unknown> = {}) => registry.callTool(name, args);
	const names = () => registry.listTools().tools.map((t) => t.name.replace(/^doc__/, ''));
	return { editor, call, names };
}

const json = (result: any) => result.structuredContent;

describe('inline sticker agent tools', () => {
	it('are listed only when the editor has the inlineSticker node, and only read while read-only', () => {
		expect(setup({ inlineStickers: false }).names()).not.toContain('list_inline_stickers');
		const { editor, names } = setup();
		expect(names()).toEqual(expect.arrayContaining(['list_inline_stickers', 'insert_inline_sticker', 'remove_inline_sticker']));
		editor.setEditable(false);
		expect(names()).toContain('list_inline_stickers');
		expect(names()).not.toContain('insert_inline_sticker');
		expect(names()).not.toContain('remove_inline_sticker');
	});

	it('inserts a sticker at a position as one undo step and returns it', async () => {
		const { editor, call } = setup();
		const result = await call('insert_inline_sticker', { id: 'party-popper', label: 'Party popper', at: 7 });
		expect(result.isError).toBeFalsy();
		expect(json(result).sticker).toEqual({ pos: 7, id: 'party-popper', shortcode: ':party-popper:', label: 'Party popper', size: 24 });
		expect(editor.getText()).toBe('Hello :party-popper:world');
		editor.commands.undo();
		expect(getInlineStickerNodes(editor)).toHaveLength(0);
		expect(editor.getText()).toBe('Hello world');
	});

	it('reports the configured default size and an explicit size', async () => {
		const { call } = setup({ inlineStickers: { size: 32 } });
		await call('insert_inline_sticker', { id: 'a', at: 1 });
		await call('insert_inline_sticker', { id: 'b', at: 2, size: 48 });
		const { stickers } = json(await call('list_inline_stickers'));
		expect(stickers.map((s: any) => [s.pos, s.id, s.size])).toEqual([
			[1, 'a', 32],
			[2, 'b', 48]
		]);
	});

	it('takes an explicit shortcode for refs that are not shortcode-shaped', async () => {
		const { call, editor } = setup();
		const bad = await call('insert_inline_sticker', { id: 'editor:star', at: 1 });
		expect(bad.isError).toBe(true);
		expect(bad.content[0].text).toMatch(/not a valid shortcode.*Pass `shortcode`/);
		expect(getInlineStickerNodes(editor)).toHaveLength(0);
		const ok = await call('insert_inline_sticker', { id: 'editor:star', shortcode: ':star:', at: 1 });
		expect(json(ok).sticker).toMatchObject({ id: 'editor:star', shortcode: ':star:' });
	});

	it('refuses positions outside text and invalid arguments without changing the document', async () => {
		const { call, editor } = setup({ content: '<p>One</p><p>Two</p>' });
		const before = editor.getJSON();
		const between = await call('insert_inline_sticker', { id: 'star', at: 5 });
		expect(between.isError).toBe(true);
		expect(between.content[0].text).toMatch(/can't go at position 5/);
		const outside = await call('insert_inline_sticker', { id: 'star', at: 999 });
		expect(outside.content[0].text).toMatch(/outside the document/);
		const extra = await call('insert_inline_sticker', { id: 'star', colour: 'red' });
		expect(extra.isError).toBe(true);
		const tooBig = await call('insert_inline_sticker', { id: 'star', size: 4096 });
		expect(tooBig.isError).toBe(true);
		expect(editor.getJSON()).toEqual(before);
	});

	it('removes a sticker by pos and refuses an unknown pos', async () => {
		const { call, editor } = setup();
		await call('insert_inline_sticker', { id: 'star', at: 1 });
		await call('insert_inline_sticker', { id: 'heart', at: 8 });
		const miss = await call('remove_inline_sticker', { pos: 3 });
		expect(miss.isError).toBe(true);
		expect(miss.content[0].text).toMatch(/No inline sticker at position 3\. Inline stickers are at 1, 8\./);
		const result = json(await call('remove_inline_sticker', { pos: 1 }));
		expect(result.removed).toMatchObject({ pos: 1, id: 'star' });
		expect(result.stickers).toEqual([expect.objectContaining({ pos: 7, id: 'heart' })]);
		expect(editor.getText()).toBe('Hello :heart:world');
	});
});
