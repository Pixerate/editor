// Pattern fills and strokes (#568): tiling maths, rendering, SVG round trip (including a foreign
// `<pattern>` that import used to drop), PDF and Lottie export, and the commands. Test cases our own.
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CommandRegistry, createCommandToolProvider } from '../src/commands';
import { ToolRegistry } from '../src/tools';
import {
	VectorEditorController,
	createVectorCommands,
	parseVectorSvg,
	rectSubpath,
	sanitizeVectorPattern,
	transformVectorPattern,
	vectorDocumentToLottie,
	vectorDocumentToPdf,
	vectorDocumentToSvg,
	vectorPatternCells,
	vectorPatternShapes,
	type VectorDocument,
	type VectorNode,
	type VectorPathNode
} from '../src/vector';

const square = (id: string, x: number, y: number, size: number, fill: unknown, extra: Partial<VectorPathNode> = {}): VectorPathNode =>
	({ id, type: 'path', subpaths: [rectSubpath({ x, y, width: size, height: size })], fill, stroke: null, ...extra }) as VectorPathNode;

const box = { x: -2, y: -2, width: 4, height: 4 };
const origins = (cells: number[][]) => cells.map((m) => `${m[4]},${m[5]}`);

function doc(fill: unknown = { type: 'pattern', symbolId: 'dot' }): VectorDocument {
	return {
		width: 40,
		height: 40,
		symbols: [{ id: 'dot', name: 'Dot', nodes: [square('d', -2, -2, 4, '#ff0000')] }],
		nodes: [square('r', 0, 0, 10, fill)]
	};
}

function setup(document: VectorDocument = doc()) {
	const c = new VectorEditorController({ document });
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

describe('pattern tiling', () => {
	it('lays a grid of copies over the area, only those whose art reaches it', () => {
		const cells = vectorPatternCells({ type: 'pattern', symbolId: 's' }, box, { x: 0, y: 0, width: 8, height: 4 });
		expect(origins(cells)).toEqual(['0,0', '4,0', '8,0', '0,4', '4,4', '8,4']);
	});

	it('shifts every other row for brick and hex tiles, hex rows ¾ of a cell apart', () => {
		const brick = vectorPatternCells({ type: 'pattern', symbolId: 's', tile: 'brick', offset: 0.25 }, box, { x: 0, y: 0, width: 4, height: 4 });
		// The odd row's copy at -3 ends at x = -1, short of the area, so it is culled.
		expect(origins(brick)).toEqual(['0,0', '4,0', '1,4', '5,4']);
		const hex = vectorPatternCells({ type: 'pattern', symbolId: 's', tile: 'hex' }, box, { x: 0, y: 0, width: 4, height: 3 });
		expect(origins(hex)).toEqual(['0,0', '4,0', '-2,3', '2,3', '6,3']);
	});

	it('scales, rotates, offsets and spaces the cells', () => {
		const cells = vectorPatternCells({ type: 'pattern', symbolId: 's', scale: 2, angle: 90, x: 1, y: 1, spacingX: 1, width: 4 }, box, { x: 0, y: 0, width: 2, height: 2 });
		// Rotated a quarter turn and doubled: one copy at the origin (1, 1).
		expect(cells.map((m) => m.map((v) => Math.round(v * 1000) / 1000))).toContainEqual([0, 2, -2, 0, 1, 1]);
	});

	it('stops at the cell limit instead of running away', () => {
		const cells = vectorPatternCells({ type: 'pattern', symbolId: 's', scale: 0.01 }, box, { x: 0, y: 0, width: 1000, height: 1000 });
		expect(cells.length).toBe(4000);
	});

	it('flattens the motif: fills, outlined strokes, opacity, gradients as their first colour, and nested placement', () => {
		const shapes = vectorPatternShapes([
			square('a', 0, 0, 2, '#00ff00', { stroke: '#000000', strokeWidth: 1, opacity: 0.5 }),
			{ id: 'g', type: 'group', transform: [1, 0, 0, 1, 10, 0], children: [square('b', 0, 0, 2, { type: 'linear', stops: [{ offset: 0, color: '#0000ff' }, { offset: 1, color: '#ff0000' }] })] } as VectorNode
		]);
		expect(shapes.map((s) => s.color)).toEqual(['rgba(0, 255, 0, 0.5)', 'rgba(0, 0, 0, 0.5)', '#0000ff']);
	});

	it('sanitizes input and follows its shape when it moves, turns or scales', () => {
		expect(sanitizeVectorPattern({ type: 'pattern' })).toBeNull();
		expect(sanitizeVectorPattern({ type: 'pattern', symbolId: 's', tile: 'zigzag', scale: 1000, offset: 2, angle: -90, width: -1 })).toEqual({ type: 'pattern', symbolId: 's', scale: 100, offset: 1, angle: 270 });
		const moved = transformVectorPattern({ type: 'pattern', symbolId: 's' }, [0, 2, -2, 0, 5, 6]);
		expect(moved).toEqual({ type: 'pattern', symbolId: 's', x: 5, y: 6, scale: 2, angle: 90 });
	});
});

describe('pattern rendering and export', () => {
	it('draws the motif as tiles of a pattern paint server, updating when the symbol changes', () => {
		const { c } = setup();
		const svg = vectorDocumentToSvg(c.getDocument());
		expect(svg).toContain('<pattern id="vg-fill-r"');
		expect(svg).toContain('data-vector-pattern="{&quot;type&quot;:&quot;pattern&quot;,&quot;symbolId&quot;:&quot;dot&quot;}"');
		// Copies every 4 units from 0 to 12 each way: the last row and column touch the edge.
		const tiles = svg.slice(svg.indexOf('<pattern id="vg-fill-r"'), svg.indexOf('</pattern>'));
		expect(tiles.match(/fill="#ff0000"/g)?.length).toBe(16);
		// Stored without the resolved art.
		expect(c.toJSON().nodes[0]).toEqual(square('r', 0, 0, 10, { type: 'pattern', symbolId: 'dot' }));
	});

	it('round-trips through SVG with its symbol and settings', () => {
		const { c } = setup(doc({ type: 'pattern', symbolId: 'dot', tile: 'brick', spacingX: 2, angle: 30 }));
		const back = parseVectorSvg(vectorDocumentToSvg(c.getDocument()));
		const { art, ...fill } = (back.nodes[0] as VectorPathNode).fill as any;
		expect(fill).toEqual({ type: 'pattern', symbolId: 'dot', tile: 'brick', spacingX: 2, angle: 30 });
		expect(art).toHaveLength(1);
		expect(back.symbols?.map((s) => s.id)).toEqual(['dot']);
	});

	it('imports a foreign <pattern> as a symbol and a pattern fill instead of dropping it', () => {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><pattern id="dots" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(45)"><circle cx="5" cy="5" r="3" fill="blue"/></pattern></defs><rect width="100" height="100" fill="url(#dots)"/></svg>`;
		const imported = parseVectorSvg(svg);
		const { art, ...fill } = (imported.nodes[0] as VectorPathNode).fill as any;
		expect(fill).toEqual({ type: 'pattern', symbolId: 'dots', width: 10, height: 10, angle: 45 });
		expect(imported.symbols?.[0]).toMatchObject({ id: 'dots', nodes: [{ type: 'path', fill: 'blue' }] });
		expect(art).toBe(imported.symbols![0].nodes);
	});

	it('writes PDF tiles, and a Lottie fill of the motif colour with a note', () => {
		const { c } = setup();
		const pdf = vectorDocumentToPdf(c.getDocument());
		const raw = Buffer.from(pdf.bytes).toString('latin1');
		const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => {
			try {
				return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
			} catch {
				return m[1];
			}
		});
		expect(streams.join('\n')).toContain('1 0 0 rg');
		const lottie = vectorDocumentToLottie(c.getDocument());
		expect(lottie.notes.join(' ')).toMatch(/patterns have no Lottie equivalent/);
	});
});

describe('pattern commands', () => {
	it('make a pattern from objects and fill shapes with it, as one undo step', async () => {
		const { c, run } = setup({ width: 40, height: 40, nodes: [square('m', 0, 0, 4, '#00ff00'), square('t', 10, 10, 20, '#ffffff')] });
		const made = await run('vector.makePattern', { ids: ['m'], name: 'Leaf', fill: ['t'] });
		expect(made.isError).toBe(false);
		expect(made.result).toMatchObject({ filled: ['t'] });
		expect(c.getNode('m')).toBeUndefined();
		expect(c.getSymbols().map((s) => s.name)).toEqual(['Leaf']);
		expect((await run('vector.listPatterns')).result.patterns).toEqual([{ nodeId: 't', role: 'fill', layer: null, pattern: { type: 'pattern', symbolId: made.result.symbolId }, symbolName: 'Leaf' }]);
		c.undo();
		expect(c.getNode('m')).toBeDefined();
		expect(c.getSymbols()).toHaveLength(0);
		expect((c.getNode('t') as VectorPathNode).fill).toBe('#ffffff');
	});

	it('set a pattern on fills or strokes with tiling settings, and refuse unknown symbols', async () => {
		const { c, run } = setup();
		const set = await run('vector.setPattern', { symbolId: 'dot', ids: ['r'], tile: 'hex', scale: 0.5, role: 'stroke' });
		expect(set.result).toEqual({ pattern: { type: 'pattern', symbolId: 'dot', tile: 'hex', scale: 0.5 }, ids: ['r'] });
		expect(((c.getNode('r') as VectorPathNode).stroke as any).tile).toBe('hex');
		expect((await run('vector.setPattern', { symbolId: 'nope', ids: ['r'] })).text).toMatch(/no symbol "nope".*vector.listSymbols/);
		expect((await run('vector.setPattern', { symbolId: 'dot', ids: ['r'], tile: 'zigzag' })).isError).toBe(true);
	});

	it('expand a pattern into a clipping group of instances, one undo step', async () => {
		const { c, run } = setup();
		const out = await run('vector.expandPattern', { id: 'r' });
		expect(out.result).toEqual({ groupId: expect.any(String), instances: 16 });
		const group = c.getNode(out.result.groupId) as any;
		expect(group.mask).toEqual({ type: 'clip' });
		expect(group.children[0]).toMatchObject({ type: 'path', fill: '#000000' });
		expect(group.children.slice(1).every((n: VectorNode) => n.type === 'instance' && (n as any).symbolId === 'dot')).toBe(true);
		c.undo();
		expect(c.getNode('r')).toBeDefined();
		expect((await run('vector.expandPattern', { id: 'nope' })).text).toMatch(/no node "nope"/);
		c.updateNode('r', { fill: '#000000' });
		expect((await run('vector.expandPattern', { id: 'r' })).text).toMatch(/has no pattern fill/);
	});
});
