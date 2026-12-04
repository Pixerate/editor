// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { ChartController, chartFacetGrid, chartFromMermaid, chartToMermaid, chartToOoxml, createChartSpec, createChartToolProvider, layoutChart, normalizeChartSpec, type ChartMark, type ChartScene } from '../src/chart';
import { ToolRegistry } from '../src/tools';

const countries = ['France', 'Germany', 'Italy', 'Spain', 'Poland', 'Sweden'];
const lines = (extra: Record<string, unknown> = {}) =>
	createChartSpec({
		type: 'line',
		categories: ['2021', '2022', '2023', '2024'],
		series: countries.map((name, i) => ({ id: `s${i}`, name, values: [1, 2, 3, 4].map((k) => k * (i + 1)) })),
		facet: { by: 'series' },
		...extra
	} as never);
const bars = (extra: Record<string, unknown> = {}) =>
	createChartSpec({
		type: 'bar',
		categories: ['Q1', 'Q2', 'Q3', 'Q4'],
		series: [
			{ id: 'n', name: 'North', values: [3, 5, 2, 6] },
			{ id: 's', name: 'South', values: [4, 1, 5, 3] }
		],
		facet: { by: 'category', columns: 2 },
		...extra
	} as never);

type Text = Extract<ChartMark, { kind: 'text' }>;
const titles = (scene: ChartScene) => scene.marks.filter((m): m is Text => m.role === 'facet-title');
const inPanel = (scene: ChartScene, p: number) => scene.marks.filter((m) => m.key.startsWith(`facet-${p}-`));
const yTicks = (scene: ChartScene, p: number) => inPanel(scene, p).filter((m): m is Text => m.kind === 'text' && m.key.startsWith(`facet-${p}-tick-y`)).map((m) => m.text);

describe('small multiples layout', () => {
	it('draws one panel per series, titled in its colour, with no legend', () => {
		const scene = layoutChart(lines(), { width: 720, height: 480 });
		expect(scene.warnings).toEqual([]);
		const t = titles(scene);
		expect(t.map((m) => m.text)).toEqual(countries);
		const line0 = scene.marks.find((m) => m.key === 'facet-0-line-s0') as { stroke: string };
		expect(t[0].fill).toBe(line0.stroke);
		expect(t[2].target).toEqual({ kind: 'series', seriesId: 's2' });
		expect(scene.marks.some((m) => m.role === 'legend-swatch')).toBe(false);
		// Each panel draws only its own series, and every key is unique.
		expect(scene.marks.filter((m) => m.role === 'line').map((m) => m.key)).toEqual(countries.map((_, i) => `facet-${i}-line-s${i}`));
		expect(new Set(scene.marks.map((m) => m.key)).size).toBe(scene.marks.length);
		// No scales: dragging is off in small multiples.
		expect(scene.valueScale).toBeUndefined();
		expect(scene.categoryScale).toBeUndefined();
	});

	it('lays the grid out by width, and labels categories along the bottom row only', () => {
		// 720 px fits 4 columns of 140 px; 6 panels spread over 2 rows of 3.
		expect(chartFacetGrid(6, null, 696)).toEqual({ columns: 3, rows: 2, narrowed: false });
		expect(chartFacetGrid(6, 2, 696)).toEqual({ columns: 2, rows: 3, narrowed: false });
		expect(chartFacetGrid(6, 6, 300)).toEqual({ columns: 2, rows: 3, narrowed: true });
		const scene = layoutChart(lines(), { width: 720, height: 480 });
		const t = titles(scene);
		expect(new Set(t.map((m) => m.y)).size).toBe(2);
		const xLabels = (p: number) => inPanel(scene, p).filter((m) => m.key.startsWith(`facet-${p}-tick-x-`)).length;
		expect([0, 1, 2].map(xLabels)).toEqual([0, 0, 0]);
		expect([3, 4, 5].map(xLabels)).toEqual([4, 4, 4]);
	});

	it('shares one value range across panels, or fits each one with sharedY false', () => {
		const shared = layoutChart(lines(), { width: 720, height: 480 });
		expect(yTicks(shared, 0)).toEqual(yTicks(shared, 5));
		const own = layoutChart(lines({ facet: { by: 'series', sharedY: false } }), { width: 720, height: 480 });
		expect(yTicks(own, 0)).not.toEqual(yTicks(own, 5));
		// Same range: the smallest series sits low in its panel.
		const top = (scene: ChartScene, p: number) => {
			const pts = inPanel(scene, p).filter((m): m is Extract<ChartMark, { kind: 'circle' }> => m.role === 'point');
			return Math.min(...pts.map((c) => c.cy)) - (titles(scene)[p].y as number);
		};
		expect(top(shared, 0)).toBeGreaterThan(top(own, 0));
	});

	it('splits by category with every series in each panel, targets in the chart\'s terms, and the legend', () => {
		const scene = layoutChart(bars(), { width: 600, height: 400, selection: { kind: 'point', seriesId: 's', index: 2 } });
		expect(titles(scene).map((m) => m.text)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
		const panelBars = (p: number) => inPanel(scene, p).filter((m) => m.role === 'bar');
		expect(panelBars(2).map((m) => m.target)).toEqual([
			{ kind: 'point', seriesId: 'n', index: 2 },
			{ kind: 'point', seriesId: 's', index: 2 }
		]);
		// Only Q3's South bar is selected.
		expect(scene.marks.filter((m) => m.role === 'bar' && m.selected).map((m) => m.key)).toEqual(['facet-2-bar-s-0']);
		expect(scene.marks.filter((m) => m.role === 'legend-label').map((m) => (m as Text).text)).toEqual(['North', 'South']);
		// The title names the category, so no category label repeats it.
		expect(scene.marks.some((m) => m.key.includes('tick-x-'))).toBe(false);
	});

	it('mutes by highlight and keeps callouts in their panel', () => {
		const spec = bars({ highlight: ['Q2'] });
		spec.series[0].callouts = [null, 'Peak', null, null];
		const scene = layoutChart(spec, { width: 600, height: 400 });
		const muted = scene.marks.filter((m) => m.role === 'bar' && m.opacity !== undefined).map((m) => m.key);
		expect(muted).toEqual(['facet-0-bar-n-0', 'facet-0-bar-s-0', 'facet-2-bar-n-0', 'facet-2-bar-s-0', 'facet-3-bar-n-0', 'facet-3-bar-s-0']);
		expect(scene.marks.filter((m) => m.role === 'callout' && m.kind === 'text').map((m) => m.key)).toEqual([expect.stringMatching(/^facet-1-/)]);
	});

	it('warns when panels get too small, and when asked-for columns do not fit', () => {
		const short = layoutChart(lines(), { width: 720, height: 180 });
		expect(short.warnings.find((w) => w.code === 'panels-small')?.message).toMatch(/too small to read/);
		const narrow = layoutChart(lines({ facet: { by: 'series', columns: 6 } }), { width: 400, height: 900 });
		expect(narrow.warnings.find((w) => w.code === 'panels-small')?.message).toMatch(/6 panels per row need .* drawn 2 per row/);
		expect(new Set(titles(narrow).map((m) => m.x)).size).toBe(2);
	});

	it('draws one chart, with a reason, where small multiples do not apply', () => {
		const pie = layoutChart(lines({ type: 'pie' }), { width: 600, height: 400 });
		expect(titles(pie)).toEqual([]);
		expect(pie.warnings.find((w) => w.code === 'facets-skipped')?.message).toMatch(/pie chart/);
		const one = layoutChart(lines({ series: [{ id: 'a', name: 'A', values: [1, 2, 3, 4] }] }), { width: 600, height: 400 });
		expect(one.warnings.find((w) => w.code === 'facets-skipped')?.message).toMatch(/at least two visible series/);
	});
});

describe('small multiples in the spec and exports', () => {
	it('normalizes the facet and refuses bad values', () => {
		expect(normalizeChartSpec({ type: 'line', facet: { by: 'category' } }).spec.facet).toEqual({ by: 'category', columns: null, sharedY: true });
		expect(normalizeChartSpec({ type: 'line', facet: null }).spec).not.toHaveProperty('facet');
		const bad = normalizeChartSpec({ type: 'line', facet: { by: 'rows', columns: 0, wrap: true } }).issues.map((i) => i.path);
		expect(bad).toEqual(['facet.wrap', 'facet.by', 'facet.columns']);
	});

	it('saves Office charts as one chart with a note, and keeps the facet through Mermaid', () => {
		expect(chartToOoxml(lines()).issues.join(' ')).toMatch(/Office has no small multiples/);
		const back = chartFromMermaid(chartToMermaid(lines())).spec;
		expect(back.facet).toEqual({ by: 'series', columns: null, sharedY: true });
	});
});

describe('small multiples through the chart tools', () => {
	const setup = (spec = lines({ facet: null })) => {
		const controller = new ChartController({ spec });
		const registry = new ToolRegistry({ validateArguments: true });
		registry.register(createChartToolProvider(controller, { namespace: '' }));
		return { controller, registry };
	};

	it('splits with set_chart_facets as one undo step and returns the panels', async () => {
		const { controller, registry } = setup();
		const res = await registry.callTool('set_chart_facets', { by: 'series', columns: 3 });
		expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
		const out = res.structuredContent as { facet: unknown; panels: { index: number; name: string }[] };
		expect(out.facet).toEqual({ by: 'series', columns: 3, sharedY: true });
		expect(out.panels.map((p) => p.name)).toEqual(countries);
		// Missing fields keep their value.
		await registry.callTool('set_chart_facets', { by: 'series', sharedY: false });
		expect(controller.getSpec().facet).toEqual({ by: 'series', columns: 3, sharedY: false });
		controller.undo();
		expect(controller.getSpec().facet).toEqual({ by: 'series', columns: 3, sharedY: true });
		const render = (await registry.callTool('render_chart', { width: 720, height: 200 })).structuredContent as { warnings: { code: string }[] };
		expect(render.warnings.map((w) => w.code)).toContain('panels-small');
	});

	it('removes facets with remove_chart_facets', async () => {
		const { controller, registry } = setup(lines());
		expect((await registry.callTool('remove_chart_facets', {})).structuredContent).toEqual({ removed: true });
		expect(controller.getSpec()).not.toHaveProperty('facet');
		expect((await registry.callTool('remove_chart_facets', {})).structuredContent).toEqual({ removed: false });
	});

	it('refuses other chart types, too few panels and bad arguments, changing nothing', async () => {
		const pie = setup(lines({ type: 'pie', facet: null }));
		const res = await pie.registry.callTool('set_chart_facets', { by: 'series' });
		expect(res.isError).toBe(true);
		expect(JSON.stringify(res.content)).toMatch(/bar, line and area charts; this is a pie chart/);
		const one = setup(lines({ facet: null, series: [{ id: 'a', name: 'A', values: [1, 2, 3, 4] }] }));
		expect(JSON.stringify((await one.registry.callTool('set_chart_facets', { by: 'series' })).content)).toMatch(/at least two visible series/);
		const { controller, registry } = setup();
		for (const args of [{ by: 'rows' }, { by: 'series', columns: 13 }, { by: 'series', wrap: true }, {}]) {
			expect((await registry.callTool('set_chart_facets', args)).isError, JSON.stringify(args)).toBe(true);
		}
		expect(controller.getSpec()).not.toHaveProperty('facet');
	});
});
