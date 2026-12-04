// Recolouring artwork (#573): the colour inventory, mapping colours with a preserve mode and
// tolerance, and reducing the palette. Test cases our own.
import { describe, expect, it } from 'vitest';
import { CommandRegistry, createCommandToolProvider } from '../src/commands';
import { ToolRegistry } from '../src/tools';
import {
	VectorEditorController,
	collectVectorColors,
	createVectorCommands,
	planVectorRecolor,
	recolorVectorColor,
	rectSubpath,
	reduceVectorColors,
	vectorColorKey,
	vectorDocumentToSvg,
	type VectorNode,
	type VectorPathNode
} from '../src/vector';

const rect = (id: string, fill: unknown, extra: Partial<VectorPathNode> = {}): VectorPathNode =>
	({ id, type: 'path', subpaths: [rectSubpath({ x: 0, y: 0, width: 10, height: 10 })], fill, stroke: null, ...extra }) as VectorPathNode;

const art = (): VectorNode[] => [
	rect('a', '#ff0000', { stroke: '#000000' }),
	rect('b', { type: 'linear', stops: [{ offset: 0, color: '#FF0000' }, { offset: 1, color: '#0000ff' }] }),
	{ id: 'g', type: 'group', children: [rect('c', '#00ff00'), rect('d', '#ff0000')] } as VectorNode
];

function setup(nodes: VectorNode[] = art(), background?: string) {
	const c = new VectorEditorController({ document: { width: 100, height: 100, nodes, ...(background ? { background } : {}) } });
	const commands = new CommandRegistry();
	for (const spec of createVectorCommands(c)) commands.register(spec);
	const tools = new ToolRegistry();
	tools.register(createCommandToolProvider(commands));
	const run = async (id: string, params: Record<string, unknown> = {}) => {
		const r = await tools.callTool('run_command', { id, params });
		return { isError: !!r.isError, result: (r.structuredContent as any)?.result, text: r.content.map((p: any) => p.text ?? '').join('') };
	};
	return { c, run };
}

const fillOf = (c: VectorEditorController, id: string) => (c.getNode(id) as VectorPathNode).fill;

describe('vectorColorKey', () => {
	it('normalises colours and ignores non-colours', () => {
		expect(vectorColorKey('#F00')).toBe('#ff0000');
		expect(vectorColorKey('rgb(0, 0, 255)')).toBe('#0000ff');
		for (const v of ['', 'none', 'transparent', 'currentColor', 'url(#p)', 'var(--x)', null, 3]) expect(vectorColorKey(v)).toBeNull();
	});
});

describe('collectVectorColors', () => {
	it('counts every use, with the nodes and roles, most used first', () => {
		const colors = collectVectorColors(art(), { background: '#ffffff' });
		expect(colors[0]).toEqual({ hex: '#ff0000', uses: 3, nodeIds: ['a', 'b', 'd'], roles: ['fill', 'fill-gradient'] });
		expect(colors.map((u) => u.hex).sort()).toEqual(['#000000', '#0000ff', '#00ff00', '#ff0000', '#ffffff']);
		expect(colors.find((u) => u.hex === '#000000')!.roles).toEqual(['stroke']);
		expect(colors.find((u) => u.hex === '#ffffff')!.roles).toEqual(['background']);
	});

	it('counts a paint stack once, not its shorthand as well, and skips blend steps', () => {
		const stacked = rect('s', '#123456', { fills: [{ paint: '#123456' }, { paint: '#abcdef' }] } as Partial<VectorPathNode>);
		const step = rect('step', '#999999', { blendStep: true } as Partial<VectorPathNode>);
		const colors = collectVectorColors([stacked, step]);
		expect(colors.map((u) => [u.hex, u.uses])).toEqual([
			['#123456', 1],
			['#abcdef', 1]
		]);
	});
});

describe('planVectorRecolor / recolorVectorColor', () => {
	it('maps exactly, within a tolerance, and keeps the source alpha', () => {
		const plan = planVectorRecolor([{ from: '#ff0000', to: '#0000ff' }]);
		if (typeof plan === 'string') throw new Error(plan);
		expect(recolorVectorColor('#FF0000', plan)).toBe('#0000ff');
		expect(recolorVectorColor('#ff000080', plan)).toBe('#0000ff80');
		expect(recolorVectorColor('#fe0000', plan)).toBeNull();
		const loose = planVectorRecolor([{ from: '#ff0000', to: '#0000ff' }], { tolerance: 0.05 });
		if (typeof loose === 'string') throw new Error(loose);
		expect(recolorVectorColor('#fe0000', loose)).toBe('#0000ff');
	});

	it('keeps lightness or shifts a tint for shades of the source', () => {
		const tint = planVectorRecolor([{ from: '#808080', to: '#ff0000' }], { preserve: 'tint', tolerance: 1 });
		const lightness = planVectorRecolor([{ from: '#808080', to: '#ff0000' }], { preserve: 'lightness', tolerance: 1 });
		const hue = planVectorRecolor([{ from: '#808080', to: '#ff0000' }], { preserve: 'hue', tolerance: 1 });
		if (typeof tint === 'string' || typeof lightness === 'string' || typeof hue === 'string') throw new Error('bad plan');
		expect(recolorVectorColor('#808080', tint)).toBe('#ff0000');
		// A lighter grey becomes a lighter red; the exact target is kept for the source itself.
		const lighter = recolorVectorColor('#c0c0c0', tint)!;
		expect(lighter).not.toBe('#ff0000');
		expect(parseInt(lighter.slice(3, 5), 16)).toBeGreaterThan(0);
		expect(recolorVectorColor('#000000', lightness)).not.toBe('#ff0000');
		// A grey has no chroma, so preserving hue leaves it grey.
		expect(recolorVectorColor('#404040', hue)).toBe('#404040');
	});

	it('explains bad mappings', () => {
		expect(planVectorRecolor([])).toMatch(/at least one/);
		expect(planVectorRecolor([{ from: 'none', to: '#000' }])).toMatch(/map\[0\]\.from/);
		expect(planVectorRecolor([{ from: '#000', to: 'teal-ish' }])).toMatch(/map\[0\]\.to/);
		expect(planVectorRecolor([{ from: '#000', to: '#fff' }, { from: '#000000', to: '#eee' }])).toMatch(/twice/);
		expect(planVectorRecolor([{ from: '#000', to: '#fff' }], { tolerance: 2 })).toMatch(/tolerance/);
		expect(planVectorRecolor([{ from: '#000', to: '#fff' }], { preserve: 'nope' as never })).toMatch(/preserve/);
	});
});

describe('reduceVectorColors', () => {
	it('merges the closest colours into the most used one', () => {
		const colors = collectVectorColors([rect('a', '#ff0000'), rect('b', '#ff0000'), rect('c', '#fe0101'), rect('d', '#0000ff')]);
		expect(reduceVectorColors(colors, 2)).toEqual([{ from: '#fe0101', to: '#ff0000' }]);
		expect(reduceVectorColors(colors, 3)).toEqual([]);
	});
});

describe('vector colour commands through the tool registry', () => {
	it('lists the colours in use, for the document or some nodes', async () => {
		const { run } = setup(art(), '#ffffff');
		const all = await run('vector.listColors');
		expect(all.isError).toBe(false);
		expect(all.result.colors.map((u: { hex: string }) => u.hex)).toContain('#ffffff');
		const some = await run('vector.listColors', { ids: ['g'] });
		expect(some.result.colors.map((u: { hex: string }) => u.hex)).toEqual(['#00ff00', '#ff0000']);
		const bad = await run('vector.listColors', { ids: ['nope'] });
		expect(bad.isError).toBe(true);
		expect(bad.text).toMatch(/nope/);
	});

	it('recolours fills, strokes and gradient stops everywhere as one undo step', async () => {
		const { c, run } = setup(art(), '#ff0000');
		const r = await run('vector.recolor', { map: [{ from: '#ff0000', to: '#1f4e79' }] });
		expect(r.isError).toBe(false);
		expect(r.result.changed.sort()).toEqual(['a', 'b', 'd']);
		expect(r.result.replaced).toEqual([{ from: '#ff0000', to: '#1f4e79', uses: 4 }]);
		expect(fillOf(c, 'a')).toBe('#1f4e79');
		expect((fillOf(c, 'b') as any).stops[0].color).toBe('#1f4e79');
		expect(fillOf(c, 'd')).toBe('#1f4e79');
		expect(c.getDocument().background).toBe('#1f4e79');
		c.undo();
		expect(fillOf(c, 'a')).toBe('#ff0000');
		expect(fillOf(c, 'd')).toBe('#ff0000');
		expect(c.getDocument().background).toBe('#ff0000');
	});

	it('limits a recolour to the given nodes and leaves the background', async () => {
		const { c, run } = setup(art(), '#ff0000');
		const r = await run('vector.recolor', { map: [{ from: '#ff0000', to: '#1f4e79' }], ids: ['g'] });
		expect(r.result.changed).toEqual(['d']);
		expect(fillOf(c, 'a')).toBe('#ff0000');
		expect(c.getDocument().background).toBe('#ff0000');
	});

	it('skips locked nodes and reports them', async () => {
		const { c, run } = setup([rect('a', '#ff0000'), rect('b', '#ff0000', { locked: true })]);
		const r = await run('vector.recolor', { map: [{ from: '#ff0000', to: '#00ff00' }] });
		expect(r.result).toMatchObject({ changed: ['a'], locked: ['b'] });
		expect(fillOf(c, 'b')).toBe('#ff0000');
		const allLocked = setup([rect('b', '#ff0000', { locked: true })]);
		const fail = await allLocked.run('vector.recolor', { map: [{ from: '#ff0000', to: '#00ff00' }] });
		expect(fail.isError).toBe(true);
		expect(fail.text).toMatch(/locked/);
	});

	it('fails usefully and changes nothing', async () => {
		const { c, run } = setup();
		const none = await run('vector.recolor', { map: [{ from: '#123456', to: '#000000' }] });
		expect(none.isError).toBe(true);
		expect(none.text).toMatch(/vector\.listColors/);
		const same = await run('vector.recolor', { map: [{ from: '#FF0000', to: '#ff0000' }] });
		expect(same.isError).toBe(true);
		expect(same.text).toMatch(/already its target/);
		const badTo = await run('vector.recolor', { map: [{ from: '#ff0000', to: 'nope' }] });
		expect(badTo.isError).toBe(true);
		expect(c.getState().canUndo).toBe(false);
	});

	it('reduces the palette to a number of colours', async () => {
		const { c, run } = setup([rect('a', '#ff0000'), rect('b', '#ff0000'), rect('c', '#fe0101'), rect('d', '#0000ff')]);
		const r = await run('vector.reduceColors', { count: 2 });
		expect(r.isError).toBe(false);
		expect(r.result).toMatchObject({ changed: ['c'], colors: 2, replaced: [{ from: '#fe0101', to: '#ff0000', uses: 1 }] });
		expect(fillOf(c, 'c')).toBe('#ff0000');
		const already = await run('vector.reduceColors', { count: 5 });
		expect(already.isError).toBe(true);
		expect(already.text).toMatch(/already uses 2 colours/);
		const bad = await run('vector.reduceColors', { count: 0 });
		expect(bad.isError).toBe(true);
	});
});

describe('global colours', () => {
	it('adds a global colour that links every equal colour, and lists it with its uses', async () => {
		const { c, run } = setup(art());
		const added = await run('vector.addGlobalColor', { name: 'Brand red', color: '#F00' });
		expect(added.isError).toBe(false);
		expect(added.result).toEqual({ id: 'gc1', name: 'Brand red', color: '#ff0000', uses: 3 });
		const listed = await run('vector.listGlobalColors');
		expect(listed.result.globalColors).toEqual([{ id: 'gc1', name: 'Brand red', color: '#ff0000', uses: 3, nodeIds: ['a', 'b', 'd'] }]);
		const colors = await run('vector.listColors');
		expect(colors.result.colors[0]).toMatchObject({ hex: '#ff0000', global: 'gc1' });
		c.undo();
		expect(c.getDocument().globalColors).toBeUndefined();
	});

	it('changes every use, locked nodes too, as one undo step', async () => {
		const { c, run } = setup([rect('a', '#ff0000'), rect('b', '#ff000080', { locked: true }), rect('c', '#00ff00')]);
		await run('vector.addGlobalColor', { name: 'Accent', color: '#ff0000' });
		const r = await run('vector.setGlobalColor', { id: 'gc1', color: '#1f4e79', name: 'Navy' });
		expect(r.isError).toBe(false);
		expect(r.result).toEqual({ id: 'gc1', name: 'Navy', color: '#1f4e79', changed: ['a', 'b'], uses: 1 });
		expect(fillOf(c, 'a')).toBe('#1f4e79');
		expect(fillOf(c, 'b')).toBe('#1f4e7980');
		expect(fillOf(c, 'c')).toBe('#00ff00');
		expect(c.getDocument().globalColors).toEqual([{ id: 'gc1', name: 'Navy', color: '#1f4e79' }]);
		c.undo();
		expect(fillOf(c, 'a')).toBe('#ff0000');
		expect(c.getDocument().globalColors).toEqual([{ id: 'gc1', name: 'Accent', color: '#ff0000' }]);
	});

	it('renames without uses, follows vector.recolor and is removed without changing colours', async () => {
		const { c, run } = setup([rect('a', '#ff0000')]);
		await run('vector.addGlobalColor', { name: 'Unused', color: '#123456' });
		const renamed = await run('vector.setGlobalColor', { id: 'gc1', name: 'Spare', color: '#654321' });
		expect(renamed.result).toMatchObject({ name: 'Spare', color: '#654321', changed: [], uses: 0 });
		await run('vector.addGlobalColor', { name: 'Red', color: '#ff0000' });
		await run('vector.recolor', { map: [{ from: '#ff0000', to: '#00aa00' }] });
		expect(c.getDocument().globalColors![1]).toEqual({ id: 'gc2', name: 'Red', color: '#00aa00' });
		const removed = await run('vector.removeGlobalColor', { id: 'gc2' });
		expect(removed.result).toEqual({ id: 'gc2' });
		expect(fillOf(c, 'a')).toBe('#00aa00');
		expect(c.getDocument().globalColors!.map((g) => g.id)).toEqual(['gc1']);
	});

	it('survives save and load, and SVG export writes the resolved colour', async () => {
		const { c, run } = setup([rect('a', '#ff0000')]);
		await run('vector.addGlobalColor', { name: 'Red', color: '#ff0000' });
		await run('vector.setGlobalColor', { id: 'gc1', color: '#336699' });
		const saved = JSON.parse(JSON.stringify(c.toJSON()));
		expect(saved.globalColors).toEqual([{ id: 'gc1', name: 'Red', color: '#336699' }]);
		const other = new VectorEditorController({ document: saved });
		expect(other.listGlobalColors()).toEqual([{ id: 'gc1', name: 'Red', color: '#336699', uses: 1, nodeIds: ['a'] }]);
		expect(vectorDocumentToSvg(other.getDocument())).toContain('#336699');
	});

	it('explains bad input and changes nothing', async () => {
		const { c, run } = setup([rect('a', '#ff0000')]);
		await run('vector.addGlobalColor', { name: 'Red', color: '#ff0000' });
		await run('vector.addGlobalColor', { name: 'Blue', color: '#0000ff' });
		const cases: Array<[string, Record<string, unknown>, RegExp]> = [
			['vector.addGlobalColor', { name: 'Red', color: '#00ff00' }, /already a global colour named "Red"/],
			['vector.addGlobalColor', { name: 'Also red', color: '#f00' }, /already the global colour "Red"/],
			['vector.addGlobalColor', { name: '  ', color: '#00ff00' }, /name must not be empty/],
			['vector.addGlobalColor', { name: 'Bad', color: 'nope' }, /not a colour/],
			['vector.setGlobalColor', { id: 'gc9', color: '#000000' }, /no global colour "gc9"/],
			['vector.setGlobalColor', { id: 'gc1' }, /color and \/ or name/],
			['vector.setGlobalColor', { id: 'gc1', color: '#0000ff' }, /would merge/],
			['vector.setGlobalColor', { id: 'gc1', name: 'Blue' }, /already a global colour named "Blue"/],
			['vector.removeGlobalColor', { id: 'gc9' }, /vector\.listGlobalColors/]
		];
		const before = c.getDocument();
		for (const [id, params, message] of cases) {
			const r = await run(id, params);
			expect(r.isError, `${id} ${JSON.stringify(params)}`).toBe(true);
			expect(r.text).toMatch(message);
		}
		expect(c.getDocument()).toBe(before);
	});
});
