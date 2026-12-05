// @vitest-environment jsdom
// Caption agent tools (#570): add, list, change and remove captions, lists of figures and
// cross-references to captions, through the tool registry.
import { describe, expect, it, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { ToolRegistry, createRichTextToolProvider } from '../src/agent';
import { baseToolName } from '../src/tools';
import { createRichTextPreset } from '../src';

const editors: Editor[] = [];
const track = (editor: Editor) => (editors.push(editor), editor);
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const CONTENT = '<h1>Report</h1><p>Intro text here.</p><table><tbody><tr><td><p>Price</p></td></tr></tbody></table><p>Body with a figure.</p><p>See it.</p>';

function setup(options: Record<string, unknown> = { captions: true, crossReferences: true }) {
	const editor = track(new Editor({ extensions: createRichTextPreset(options), content: CONTENT }));
	const registry = new ToolRegistry();
	registry.register(createRichTextToolProvider(editor, { id: 'doc', presence: false }));
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const result: any = await registry.callTool(name, args);
		return { error: result.isError ? (result.content[0].text as string) : null, value: result.structuredContent as any };
	};
	const names = () => registry.listTools().tools.map((t) => baseToolName(t.name));
	const find = async (query: string) => (await call('find_text', { query })).value.matches[0] as { from: number; to: number };
	return { editor, call, names, find };
}

const TOOLS = ['list_captions', 'add_caption', 'update_caption', 'remove_caption', 'insert_list_of_captions'];

describe('caption tools', () => {
	it('are listed only with the captions extension, and only the list tool when read-only', () => {
		expect(setup().names()).toEqual(expect.arrayContaining(TOOLS));
		const plain = setup({}).names();
		for (const name of TOOLS) expect(plain).not.toContain(name);
		const { editor, names } = setup();
		editor.setEditable(false);
		expect(names()).toContain('list_captions');
		for (const name of TOOLS.slice(1)) expect(names()).not.toContain(name);
	});

	it('adds captions below a figure and above a table, numbered per label, each one undo step', async () => {
		const { editor, call, find } = setup();
		const figure = await call('add_caption', { at: (await find('Body with')).from, text: 'Sales by month' });
		expect(figure.error).toBeNull();
		expect(figure.value.caption).toMatchObject({ label: 'Figure', number: '1', text: 'Sales by month' });
		expect(figure.value.caption.id).toMatch(/^cap-/);
		const tablePos = (await find('Price')).from;
		const table = await call('add_caption', { at: tablePos, label: 'Table', text: 'Prices' });
		expect(table.value.caption).toMatchObject({ label: 'Table', number: '1' });
		const types = editor.state.doc.toJSON().content.map((n: any) => n.type);
		expect(types).toEqual(['heading', 'paragraph', 'caption', 'table', 'paragraph', 'caption', 'paragraph']);
		const second = await call('add_caption', { at: (await find('Intro text')).from, text: 'Earlier figure' });
		expect(second.value.caption.number).toBe('1');
		const list = await call('list_captions');
		expect(list.value.captions.map((c: any) => `${c.label} ${c.number}: ${c.text}`)).toEqual(['Figure 1: Earlier figure', 'Table 1: Prices', 'Figure 2: Sales by month']);
		editor.commands.undo();
		expect((await call('list_captions')).value.captions).toHaveLength(2);
	});

	it('changes text and label, renumbering, and removes captions reporting broken references', async () => {
		const { call, find } = setup();
		const a = (await call('add_caption', { at: (await find('Intro text')).from, text: 'A' })).value.caption;
		const b = (await call('add_caption', { at: (await find('Body with')).from, text: 'B' })).value.caption;
		const ref = await call('insert_cross_reference', { at: (await find('See it')).from, targetId: b.id });
		expect(ref.error).toBeNull();
		expect(ref.value.reference).toMatchObject({ targetType: 'caption', targetId: b.id, text: 'Figure 2' });
		const changed = await call('update_caption', { id: a.id, label: 'Chart', text: 'A, renamed' });
		expect(changed.value.caption).toMatchObject({ label: 'Chart', number: '1', text: 'A, renamed' });
		const targets = (await call('list_cross_reference_targets')).value;
		expect(targets.references[0].text).toBe('Figure 1');
		expect(targets.targets.find((t: any) => t.id === b.id)).toMatchObject({ type: 'caption', label: 'Figure', number: '1', captionText: 'B' });
		const removed = await call('remove_caption', { id: b.id });
		expect(removed.value).toMatchObject({ removed: { id: b.id }, brokenCrossReferences: 1 });
		expect((await call('list_captions')).value.captions.map((c: any) => c.id)).toEqual([a.id]);
	});

	it('inserts a list of figures and references in each format', async () => {
		const { call, find } = setup();
		const fig = (await call('add_caption', { at: (await find('Body with')).from, text: 'Sales' })).value.caption;
		const list = await call('insert_list_of_captions', { at: (await find('Intro text')).from });
		expect(list.error).toBeNull();
		expect(list.value.listOfCaptions).toMatchObject({ label: 'Figure', title: 'List of Figures', entries: [{ id: fig.id, number: '1', text: 'Sales' }] });
		const tables = await call('insert_list_of_captions', { label: 'Table', title: 'Tables' });
		expect(tables.value.listOfCaptions).toMatchObject({ label: 'Table', title: 'Tables', entries: [] });
		expect((await call('list_captions')).value.listsOfCaptions).toHaveLength(2);
		const number = await call('insert_cross_reference', { at: (await find('See it')).from, targetId: fig.id, format: 'number' });
		expect(number.value.reference.text).toBe('1');
		const text = await call('insert_cross_reference', { at: (await find('See it')).from, targetId: fig.id, format: 'text' });
		expect(text.value.reference.text).toBe('Sales');
	});

	it('explains bad input', async () => {
		const { call, find, editor } = setup({ captions: true, crossReferences: true, bookmarks: true });
		const before = editor.getJSON();
		const cases: Array<[string, Record<string, unknown>, RegExp]> = [
			['add_caption', { at: 99999 }, /outside the document/],
			['add_caption', { label: '  ' }, /must not be empty/],
			['add_caption', { label: 'Fig<ure>' }, /letters, digits/],
			['update_caption', { id: 'cap-nope', text: 'x' }, /No caption with id "cap-nope".*list_captions/],
			['remove_caption', { id: 'cap-nope' }, /No caption/],
			['insert_cross_reference', { targetId: 'cap-nope', targetType: 'caption' }, /No caption with id/],
			['insert_list_of_captions', { at: 99999 }, /outside the document/]
		];
		for (const [name, args, message] of cases) {
			const r = await call(name, args);
			expect(r.error, `${name} ${JSON.stringify(args)}`).toMatch(message);
		}
		expect(editor.getJSON()).toEqual(before);
		const fig = (await call('add_caption', { at: (await find('Body with')).from, text: 'F' })).value.caption;
		expect((await call('update_caption', { id: fig.id })).error).toMatch(/text.*label/);
		const heading = (await call('list_cross_reference_targets')).value.targets.find((t: any) => t.type === 'heading');
		expect((await call('insert_cross_reference', { targetId: heading.id, format: 'number' })).error).toMatch(/only applies to captions/);
		const noCaptions = setup({ crossReferences: true });
		expect((await noCaptions.call('insert_cross_reference', { targetId: 'x', targetType: 'caption' })).error).toMatch(/no captions extension/);
	});
});
