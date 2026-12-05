// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { ToolRegistry, createRichTextToolProvider } from '../src/agent';
import { baseToolName } from '../src/tools';
import { agentCaretPluginKey, createRichTextPreset } from '../src';

const editors: Editor[] = [];
const track = (editor: Editor) => (editors.push(editor), editor);
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const STRUCTURE = ['footnotes', 'bookmarks', 'crossReferences', 'tableOfContents'] as const;
const CONTENT = '<h1>Report</h1><p>Intro text here.</p><h2>Method</h2><p>We measured it.</p><h2>Results</h2><p>It worked well.</p>';

function setup(options: Partial<Record<(typeof STRUCTURE)[number], boolean>> = { footnotes: true, bookmarks: true, crossReferences: true, tableOfContents: true }, content = CONTENT) {
	const editor = track(new Editor({ extensions: createRichTextPreset(options), content }));
	const registry = new ToolRegistry();
	registry.register(createRichTextToolProvider(editor, { id: 'doc', presence: false }));
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const result: any = await registry.callTool(name, args);
		return { error: result.isError ? (result.content[0].text as string) : null, value: result.structuredContent as any };
	};
	const names = () => registry.listTools().tools.map((t) => baseToolName(t.name));
	const find = async (query: string) => {
		const { from, to } = (await call('find_text', { query })).value.matches[0];
		return { from, to } as { from: number; to: number };
	};
	return { editor, registry, call, names, find };
}

const STRUCTURE_TOOLS = [
	'list_footnotes',
	'insert_footnote',
	'update_footnote',
	'remove_footnote',
	'list_bookmarks',
	'add_bookmark',
	'remove_bookmark',
	'list_cross_reference_targets',
	'insert_cross_reference',
	'list_tables_of_contents',
	'insert_table_of_contents',
	'update_table_of_contents'
];

describe('document-structure agent tools', () => {
	it('lists each tool only when its extension is installed', () => {
		expect(setup().names()).toEqual(expect.arrayContaining(STRUCTURE_TOOLS));
		const plain = setup({}).names();
		for (const name of STRUCTURE_TOOLS) expect(plain).not.toContain(name);
		const footnotesOnly = setup({ footnotes: true }).names();
		expect(footnotesOnly).toEqual(expect.arrayContaining(['list_footnotes', 'insert_footnote']));
		expect(footnotesOnly).not.toContain('add_bookmark');
	});

	it('keeps the list tools and hides the write tools on a read-only document', () => {
		const { editor, names } = setup();
		editor.setEditable(false);
		expect(names()).toEqual(expect.arrayContaining(['list_footnotes', 'list_bookmarks', 'list_cross_reference_targets', 'list_tables_of_contents']));
		for (const name of ['insert_footnote', 'update_footnote', 'remove_footnote', 'add_bookmark', 'remove_bookmark', 'insert_cross_reference', 'insert_table_of_contents', 'update_table_of_contents']) {
			expect(names()).not.toContain(name);
		}
	});

	it('every tool is strict and rejects unknown arguments', async () => {
		const { registry, call } = setup();
		for (const tool of registry.listTools().tools.filter((t) => STRUCTURE_TOOLS.includes(baseToolName(t.name)))) {
			expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
			expect((await call(tool.name, { typo: 1 })).error, tool.name).toMatch(/Unknown property "typo"/);
		}
	});

	describe('footnotes', () => {
		it('inserts, numbers, updates and removes footnotes, each one undo step', async () => {
			const { editor, call, find } = setup();
			const results = await find('worked');
			const first = await call('insert_footnote', { at: results.to, text: 'Within 5%.' });
			expect(first.error).toBeNull();
			expect(first.value.footnote).toMatchObject({ number: 1, text: 'Within 5%.' });
			const intro = await find('Intro');
			const second = await call('insert_footnote', { at: intro.to, text: 'See appendix.' });
			// The earlier reference renumbers to 1, the later one to 2.
			expect(second.value.footnote.number).toBe(1);
			const list = (await call('list_footnotes')).value.footnotes;
			expect(list.map((f: any) => [f.number, f.text])).toEqual([
				[1, 'See appendix.'],
				[2, 'Within 5%.']
			]);

			const updated = await call('update_footnote', { footnoteId: first.value.footnote.id, text: 'Within 2%.' });
			expect(updated.value.footnote).toMatchObject({ id: first.value.footnote.id, number: 2, text: 'Within 2%.' });

			const removed = await call('remove_footnote', { footnoteId: second.value.footnote.id });
			expect(removed.value.removed.text).toBe('See appendix.');
			expect(removed.value.footnotes).toEqual([expect.objectContaining({ number: 1, text: 'Within 2%.' })]);

			editor.commands.undo();
			expect((await call('list_footnotes')).value.footnotes).toHaveLength(2);
			editor.commands.undo();
			expect((await call('list_footnotes')).value.footnotes.find((f: any) => f.id === first.value.footnote.id).text).toBe('Within 5%.');
		});

		it('keeps the person\'s selection where it was', async () => {
			const { editor, call, find } = setup();
			editor.commands.setTextSelection({ from: 2, to: 5 });
			const at = (await find('worked')).to;
			await call('insert_footnote', { at, text: 'Note.' });
			expect(editor.state.selection.from).toBe(2);
			expect(editor.state.selection.to).toBe(5);
		});

		it('fails usefully', async () => {
			const { call } = setup();
			expect((await call('insert_footnote', { at: 0, text: 'x' })).error).toMatch(/between blocks/);
			expect((await call('insert_footnote', { at: 9999, text: 'x' })).error).toMatch(/outside the document/);
			expect((await call('insert_footnote', { text: '' })).error).toMatch(/text/);
			expect((await call('update_footnote', { footnoteId: 'nope', text: 'x' })).error).toMatch(/No footnote with id "nope"\. The document has no footnotes/);
			expect((await call('remove_footnote', { footnoteId: 'nope' })).error).toMatch(/list_footnotes/);
		});
	});

	describe('bookmarks and cross-references', () => {
		it('bookmarks text, references it, follows a move and reports broken references', async () => {
			const { call, find } = setup();
			const measured = await find('measured');
			const added = await call('add_bookmark', { ...measured, name: 'measure' });
			expect(added.error).toBeNull();
			expect(added.value).toMatchObject({ moved: false, bookmark: { name: 'measure', text: 'measured', ...measured } });
			expect((await call('list_bookmarks')).value.bookmarks).toEqual([expect.objectContaining({ id: added.value.bookmark.id, name: 'measure' })]);

			const { targets } = (await call('list_cross_reference_targets')).value;
			expect(targets.map((t: any) => [t.type, t.text])).toEqual([
				['heading', 'Report'],
				['heading', 'Method'],
				['heading', 'Results'],
				['bookmark', 'measured']
			]);
			const method = targets.find((t: any) => t.text === 'Method');
			const intro = await find('Intro text');
			const ref = await call('insert_cross_reference', { at: intro.to, targetId: method.id });
			expect(ref.value.reference).toMatchObject({ pos: intro.to, targetType: 'heading', targetId: method.id, text: 'Method' });

			const worked = await find('worked');
			const moved = await call('add_bookmark', { ...worked, name: 'measure' });
			expect(moved.value).toMatchObject({ moved: true, bookmark: { id: added.value.bookmark.id, text: 'worked' } });

			const bookmarkRef = await call('insert_cross_reference', { at: (await find('We')).from, targetId: added.value.bookmark.id });
			expect(bookmarkRef.value.reference).toMatchObject({ targetType: 'bookmark', text: 'worked' });

			const removed = await call('remove_bookmark', { bookmarkId: added.value.bookmark.id });
			expect(removed.value).toMatchObject({ removed: { name: 'measure' }, brokenCrossReferences: 1 });
			const { references } = (await call('list_cross_reference_targets')).value;
			expect(references.map((r: any) => r.broken)).toEqual([false, true]);
		});

		it('fails usefully', async () => {
			const { call, find } = setup();
			const intro = await find('Intro');
			expect((await call('add_bookmark', { from: intro.to, to: intro.from, name: 'x' })).error).toMatch(/must be before/);
			expect((await call('remove_bookmark', { bookmarkId: 'bm-1' })).error).toMatch(/No bookmark with id "bm-1"\. The document has no bookmarks/);
			expect((await call('insert_cross_reference', { targetId: 'missing' })).error).toMatch(/No heading or bookmark with id "missing"\. Known target ids: .+list_cross_reference_targets/);
			const { targets } = (await call('list_cross_reference_targets')).value;
			expect((await call('insert_cross_reference', { at: 0, targetId: targets[0].id })).error).toMatch(/between blocks/);
			expect((await call('insert_cross_reference', { targetId: targets[0].id, targetType: 'bookmark' })).error).toMatch(/No bookmark with id/);
		});
	});

	describe('tables of contents', () => {
		it('inserts a table of contents and changes its levels and title', async () => {
			const { editor, call } = setup();
			const at = editor.state.doc.child(0).nodeSize;
			const inserted = await call('insert_table_of_contents', { at, maxLevel: 1 });
			expect(inserted.error).toBeNull();
			expect(inserted.value.tableOfContents).toMatchObject({ pos: at, title: 'Contents', minLevel: 1, maxLevel: 1 });
			expect(inserted.value.tableOfContents.entries.map((e: any) => e.text)).toEqual(['Report']);

			const updated = await call('update_table_of_contents', { pos: at, title: 'In this report', maxLevel: 2 });
			expect(updated.value.tableOfContents).toMatchObject({ title: 'In this report', maxLevel: 2 });
			expect(updated.value.tableOfContents.entries.map((e: any) => e.text)).toEqual(['Report', 'Method', 'Results']);
			expect((await call('list_tables_of_contents')).value.tablesOfContents).toHaveLength(1);

			editor.commands.undo();
			expect((await call('list_tables_of_contents')).value.tablesOfContents[0].title).toBe('Contents');
		});

		it('fails usefully', async () => {
			const { call } = setup();
			expect((await call('insert_table_of_contents', { minLevel: 3, maxLevel: 2 })).error).toMatch(/must not be above/);
			expect((await call('update_table_of_contents', { pos: 0, title: 'x' })).error).toMatch(/no table of contents at 0\. The document has none; use insert_table_of_contents/);
			expect((await call('insert_table_of_contents', { maxLevel: 7 })).error).toMatch(/maxLevel/);
		});
	});
});

describe('replace_text checking sweep', () => {
	afterEach(() => vi.useRealTimers());

	it('sweeps the checking treatment over what it found before replacing, when typing is on', async () => {
		vi.useFakeTimers();
		const editor = track(new Editor({ extensions: createRichTextPreset(), content: '<p>cat and cat</p>' }));
		const registry = new ToolRegistry();
		registry.register(createRichTextToolProvider(editor, { id: 'doc', presence: { typing: { checkMs: 100 } } }));
		const call = registry.callTool('replace_text', { find: 'cat', replace: 'dog', occurrence: 2 });
		await vi.advanceTimersByTimeAsync(10);
		const caret = agentCaretPluginKey.getState(editor.state)!.carets.find((c) => c.id === 'doc')!;
		expect(caret.stage).toBe('checking');
		expect(caret.check).toEqual({ from: 9, to: 12 });
		expect(editor.getText()).toBe('cat and cat');
		await vi.runAllTimersAsync();
		const result: any = await call;
		expect(result.structuredContent).toMatchObject({ replaced: 1, ranges: [{ from: 9, to: 12 }] });
		expect(editor.getText()).toBe('cat and dog');
	});

	it('searches again when the text changed during the sweep', async () => {
		vi.useFakeTimers();
		const editor = track(new Editor({ extensions: createRichTextPreset(), content: '<p>cat and cat</p>' }));
		const registry = new ToolRegistry();
		registry.register(createRichTextToolProvider(editor, { id: 'doc', presence: { typing: { checkMs: 100 } } }));
		const call = registry.callTool('replace_text', { find: 'cat', replace: 'dog' });
		await vi.advanceTimersByTimeAsync(10);
		editor.commands.insertContentAt(1, 'A ');
		await vi.runAllTimersAsync();
		await call;
		expect(editor.getText()).toBe('A dog and dog');
	});

	it('replaces at once without typing', async () => {
		const editor = track(new Editor({ extensions: createRichTextPreset(), content: '<p>cat</p>' }));
		const registry = new ToolRegistry();
		registry.register(createRichTextToolProvider(editor, { id: 'doc' }));
		await registry.callTool('replace_text', { find: 'cat', replace: 'dog' });
		expect(editor.getText()).toBe('dog');
	});
});
