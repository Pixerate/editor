// @vitest-environment jsdom
// Citation agent tools (#575): sources, citations, style and bibliography through the tool registry.
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { ToolRegistry, createRichTextToolProvider } from '../src/agent';
import { baseToolName } from '../src/tools';
import { createRichTextPreset, getFootnotes } from '../src';

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

const CONTENT = '<h1>Essay</h1><p>Reading matters. Writing too.</p>';

function setup(options: Record<string, unknown> = { citations: true, footnotes: true }) {
	const editor = new Editor({ extensions: createRichTextPreset(options), content: CONTENT });
	editors.push(editor);
	const registry = new ToolRegistry();
	registry.register(createRichTextToolProvider(editor, { id: 'doc', presence: false }));
	const call = async (name: string, args: Record<string, unknown> = {}) => {
		const result: any = await registry.callTool(name, args);
		return { error: result.isError ? (result.content[0].text as string) : null, value: result.structuredContent as any };
	};
	const names = () => registry.listTools().tools.map((t) => baseToolName(t.name));
	const end = async (phrase: string) => (await call('find_text', { query: phrase })).value.matches[0].to as number;
	return { editor, call, names, end };
}

const TOOLS = ['list_sources', 'list_citations', 'add_source', 'update_source', 'remove_source', 'import_sources', 'insert_citation', 'convert_pandoc_citations', 'set_citation_style', 'insert_bibliography'];

const BOOK = { type: 'book', title: 'The Book of Things', author: [{ family: 'Lee', given: 'Mary' }], issued: '2019', publisher: 'Penguin' };

describe('citation tools', () => {
	it('are listed only with the citations extension, and only read tools when read-only', () => {
		expect(setup().names()).toEqual(expect.arrayContaining(TOOLS));
		const plain = setup({}).names();
		for (const name of TOOLS) expect(plain).not.toContain(name);
		const { editor, names } = setup();
		editor.setEditable(false);
		expect(names()).toEqual(expect.arrayContaining(['list_sources', 'list_citations']));
		for (const name of TOOLS.slice(2)) expect(names()).not.toContain(name);
	});

	it('adds a source with a generated key and returns its entry; refuses duplicates and bad input', async () => {
		const { call, editor } = setup();
		const added = await call('add_source', BOOK);
		expect(added.error).toBeNull();
		expect(added.value).toEqual({ id: 'lee2019', description: 'Lee · 2019 · The Book of Things', entry: 'Lee, M. (2019). The Book of Things. Penguin.' });
		expect((await call('add_source', { ...BOOK, id: 'lee2019' })).error).toMatch(/already exists\. Use update_source/);
		expect((await call('add_source', { ...BOOK, author: [{ given: 'Mary' }] })).error).toMatch(/"author\[0\]" needs "family"/);
		expect((await call('add_source', { ...BOOK, issued: 'last year' })).error).toMatch(/issued/);
		expect((await call('add_source', { type: 'book' })).error).toMatch(/title/);
		expect((await call('add_source', BOOK)).value.id).toBe('lee2019a');
		editor.commands.undo();
		expect((await call('list_sources')).value.sources.map((s: any) => s.id)).toEqual(['lee2019']);
	});

	it('cites sources, lists citations and switches style, each one undo step', async () => {
		const { call, end, editor } = setup();
		await call('add_source', BOOK);
		await call('add_source', { type: 'article-journal', title: 'An article', author: [{ family: 'Smith', given: 'Jo' }], issued: '2020', 'container-title': 'Journal', volume: '3', page: '1-9' });
		const first = await call('insert_citation', { at: await end('Reading matters'), sources: [{ id: 'lee2019', locator: '4' }] });
		expect(first.error).toBeNull();
		expect(first.value.citation).toMatchObject({ text: '(Lee, 2019, p. 4)', sources: [{ id: 'lee2019', locator: '4' }] });
		const second = await call('insert_citation', { at: await end('Writing too'), sources: [{ id: 'smith2020' }, { id: 'lee2019', prefix: 'see' }] });
		expect(second.value.citation.text).toBe('(see Lee, 2019; Smith, 2020)');
		expect((await call('insert_citation', { at: await end('Writing too'), sources: [{ id: 'nobody' }] })).error).toMatch(/No source with id "nobody".*lee2019, smith2020/);
		expect((await call('insert_citation', { at: 0, sources: [{ id: 'lee2019' }] })).error).toMatch(/between blocks/);

		const styled = await call('set_citation_style', { style: 'chicago-note' });
		expect(styled.value).toMatchObject({ style: 'chicago-note', bibliographyTitle: 'Bibliography' });
		expect(styled.value.citations.map((c: any) => [c.inNote, c.text])).toEqual([
			[true, 'Mary Lee, The Book of Things (Penguin, 2019), 4.'],
			[true, 'Jo Smith, “An article,” Journal 3 (2020); see Lee, The Book of Things.']
		]);
		expect(getFootnotes(editor.state.doc)).toHaveLength(2);
		const listed = (await call('list_citations')).value;
		expect(listed.citations[0]).toMatchObject({ inNote: true, referencePos: await end('Reading matters') });
		editor.commands.undo();
		expect((await call('list_citations')).value.style).toBe('apa');
		expect(getFootnotes(editor.state.doc)).toHaveLength(0);
		expect((await call('set_citation_style', { style: 'harvard' })).error).toMatch(/style/);
	});

	it('inserts a bibliography and keeps it current as sources change', async () => {
		const { call, end, editor } = setup();
		await call('add_source', BOOK);
		await call('insert_citation', { at: await end('Writing too'), sources: [{ id: 'lee2019' }] });
		const bib = await call('insert_bibliography', { at: editor.state.doc.content.size });
		expect(bib.error).toBeNull();
		expect(bib.value.bibliography).toMatchObject({ title: 'References', entries: [{ id: 'lee2019', text: 'Lee, M. (2019). The Book of Things. Penguin.' }] });
		const updated = await call('update_source', { id: 'lee2019', edition: '3', publisher: '' });
		expect(updated.value.entry).toBe('Lee, M. (2019). The Book of Things (3rd ed.).');
		expect((await call('list_citations')).value.bibliographies[0].entries[0].text).toBe('Lee, M. (2019). The Book of Things (3rd ed.).');
		expect((await call('update_source', { id: 'lee2019' })).error).toMatch(/at least one field/);
		expect((await call('update_source', { id: 'lee2019', title: '' })).error).toMatch(/can't be removed/);
		expect((await call('remove_source', { id: 'lee2019' })).error).toMatch(/cited by 1 citation/);
	});

	it('imports BibTeX and RIS, skipping keys already present', async () => {
		const { call } = setup();
		await call('add_source', { ...BOOK, id: 'x' });
		const bib = await call('import_sources', { format: 'bibtex', data: '@article{doe2001, author={Doe, Jane}, title={T}, journal={J}, year=2001}\n@book{x, title={Dup}, year=2000}' });
		expect(bib.value).toEqual({ added: [{ id: 'doe2001', description: 'Doe · 2001 · T' }], skipped: ['x'], warnings: [] });
		const ris = await call('import_sources', { format: 'ris', data: 'TY  - BOOK\nTI  - R\nAU  - Roe, R.\nPY  - 1999\nER  - \n' });
		expect(ris.value.added).toEqual([{ id: 'ris1', description: 'Roe · 1999 · R' }]);
		expect((await call('import_sources', { format: 'ris', data: 'nothing' })).error).toMatch(/Not RIS/);
		expect((await call('remove_source', { id: 'ris1' })).value.removed).toMatchObject({ id: 'ris1', issued: '1999' });
		expect((await call('remove_source', { id: 'ris1' })).error).toMatch(/No source with id "ris1"/);
	});
});
