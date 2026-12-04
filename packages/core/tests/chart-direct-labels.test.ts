// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { ChartController, chartFromOoxml, chartToOoxml, createChartSpec, createChartToolProvider, layoutChart, type ChartMark, type ChartScene } from '../src/chart';
import { ToolRegistry } from '../src/tools';

const lines = (extra: Record<string, unknown> = {}) =>
	createChartSpec({
		type: 'line',
		categories: ['2021', '2022', '2023', '2024'],
		series: [
			{ id: 'a', name: 'Apples', values: [10, 20, 30, 40] },
			{ id: 'b', name: 'Pears', values: [40, 30, 20, 10] },
			{ id: 'c', name: 'Plums', values: [5, 15, 25, null] }
		],
		legend: { show: true, position: 'direct' },
		...extra
	} as never);

type Text = Extract<ChartMark, { kind: 'text' }>;
const direct = (scene: ChartScene) => scene.marks.filter((m): m is Text => m.kind === 'text' && m.key.startsWith('label-direct-'));
const legendBox = (scene: ChartScene) => scene.marks.filter((m) => m.role === 'legend-swatch');

describe('direct series labels', () => {
	it('names each line at its end, in its colour, right of the plot, with no legend', () => {
		const scene = layoutChart(lines(), { width: 600, height: 360 });
		const labels = direct(scene);
		expect(labels.map((l) => l.text).sort()).toEqual(['Apples', 'Pears', 'Plums']);
		expect(legendBox(scene)).toEqual([]);
		expect(scene.warnings).toEqual([]);
		const right = scene.plot.x + scene.plot.width;
		for (const l of labels) {
			expect(l.x).toBe(right + 6);
			expect(l.anchor).toBe('start');
			expect(l.role).toBe('legend-label');
			expect(l.target).toEqual({ kind: 'series', seriesId: l.key.slice('label-direct-'.length) });
		}
		const apples = labels.find((l) => l.text === 'Apples')!;
		expect(apples.fill).toBe(scene.marks.find((m) => m.key === 'line-a')!.kind === 'path' ? (scene.marks.find((m) => m.key === 'line-a') as { stroke: string }).stroke : '');
		// Apples ends highest (40), Pears lowest (10); Plums ends at its last value (25, 2023).
		const y = (name: string) => labels.find((l) => l.text === name)!.y;
		expect(y('Apples')).toBeLessThan(y('Plums'));
		expect(y('Plums')).toBeLessThan(y('Pears'));
		const point = scene.marks.find((m) => m.key === 'point-c-2') as { cy: number };
		expect(y('Plums')).toBeCloseTo(point.cy, 6);
		// The right margin is kept for the names: the plot is narrower than with a top legend.
		const top = layoutChart(lines({ legend: { show: true, position: 'top' } }), { width: 600, height: 360 });
		expect(scene.plot.width).toBeLessThan(top.plot.width);
	});

	it('pushes labels apart where lines end close together, and says so', () => {
		const scene = layoutChart(lines({ series: [{ id: 'a', name: 'Apples', values: [1, 2, 3, 40] }, { id: 'b', name: 'Pears', values: [1, 2, 3, 40.5] }] }), { width: 600, height: 360 });
		const [p, q] = direct(scene).sort((m, n) => m.y - n.y);
		expect(q.y - p.y).toBeGreaterThanOrEqual(scene.theme.fontSize * 1.15 - 1e-9);
		expect(scene.warnings.map((w) => w.code)).toEqual(['labels-truncated']);
		expect(scene.warnings[0].message).toMatch(/1 series label was moved/);
	});

	it('labels stacked areas at the top of each band, and marks a selected series', () => {
		const scene = layoutChart(lines({ type: 'area', stacking: 'stacked' }), { width: 600, height: 360, selection: { kind: 'series', seriesId: 'b' } });
		const pears = direct(scene).find((l) => l.text === 'Pears')!;
		expect(pears.selected).toBe(true);
		expect(scene.marks.some((m) => m.key === 'label-direct-b-selection')).toBe(true);
	});

	it('falls back to a legend at the top, with a reason, where direct labels do not fit the chart', () => {
		const cases: [Record<string, unknown>, RegExp][] = [
			[{ type: 'bar' }, /all lines or areas/],
			[{ orientation: 'horizontal', type: 'area' }, /vertical/],
			[{ series: [{ id: 'a', name: 'A', values: [1, 2, 3, 4] }, { id: 'b', name: 'B', values: [1, 2, 3, 4], axis: 'secondary' }] }, /secondary value axis/],
			[{ xAxis: { reverse: true } }, /reversed/],
			[{ series: [{ id: 'a', name: 'A', values: [1, 2, 3, 4], trendlines: [{ type: 'linear' }] }, { id: 'b', name: 'B', values: [4, 3, 2, 1] }] }, /trendlines/],
			[{ type: 'pie' }, /no line ends/]
		];
		for (const [extra, reason] of cases) {
			const scene = layoutChart(lines(extra), { width: 600, height: 360 });
			expect(direct(scene)).toEqual([]);
			const w = scene.warnings.find((x) => x.code === 'legend-moved');
			expect(w?.message, JSON.stringify(extra)).toMatch(reason);
		}
		// Too narrow for the names: they go above the chart.
		const narrow = layoutChart(lines(), { width: 160, height: 200 });
		expect(direct(narrow)).toEqual([]);
		expect(legendBox(narrow).length).toBe(3);
		expect(narrow.warnings.find((x) => x.code === 'legend-moved')?.message).toMatch(/px wide/);
	});

	it('draws nothing with the legend hidden or a single series', () => {
		expect(direct(layoutChart(lines({ legend: { show: false, position: 'direct' } }), { width: 600, height: 360 }))).toEqual([]);
		expect(direct(layoutChart(lines({ series: [{ id: 'a', name: 'A', values: [1, 2] }] }), { width: 600, height: 360 }))).toEqual([]);
	});

	it('writes Office name labels on each last point with no legend, and reads them back as direct', () => {
		const { xml } = chartToOoxml(lines());
		expect(xml).not.toContain('<c:legend>');
		expect(xml).toContain('<c:dLbl><c:idx val="3"/><c:dLblPos val="r"/>');
		expect(xml).toContain('<c:dLbl><c:idx val="2"/><c:dLblPos val="r"/>');
		const back = chartFromOoxml(xml).spec!;
		expect(back.legend).toEqual({ show: true, position: 'direct' });
		expect(back.series.map((s) => s.dataLabels)).toEqual([undefined, undefined, undefined]);
		// Areas have no label position in Office.
		expect(chartToOoxml(lines({ type: 'area' })).xml).toContain('<c:dLbl><c:idx val="3"/><c:showLegendKey val="0"/>');
	});
});

describe('direct labels through the chart tools', () => {
	const setup = () => {
		const controller = new ChartController({ spec: lines({ legend: { show: true, position: 'bottom' } }) });
		const registry = new ToolRegistry({ validateArguments: true });
		registry.register(createChartToolProvider(controller, { namespace: '' }));
		return { controller, registry };
	};

	it('sets the legend position to direct with update_chart, and render_chart reports a fallback', async () => {
		const { controller, registry } = setup();
		const res = await registry.callTool('update_chart', { legend: { position: 'direct' } });
		expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
		expect(controller.getSpec().legend).toEqual({ show: true, position: 'direct' });
		const ok = (await registry.callTool('render_chart', { width: 600, height: 360 })).structuredContent as { svg: string; warnings: { code: string }[] };
		expect(ok.svg).toContain('Apples');
		expect(ok.warnings.filter((w) => w.code === 'legend-moved')).toEqual([]);
		const narrow = (await registry.callTool('render_chart', { width: 160, height: 200 })).structuredContent as { warnings: { code: string; message: string }[] };
		expect(narrow.warnings.find((w) => w.code === 'legend-moved')?.message).toMatch(/at the top/);
	});

	it('refuses an unknown position with the allowed values', async () => {
		const { registry } = setup();
		const res = await registry.callTool('update_chart', { legend: { position: 'inline' } });
		expect(res.isError).toBe(true);
		expect(JSON.stringify(res.content)).toMatch(/direct/);
	});
});
