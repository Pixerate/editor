// Small multiples (#567): a bar, line or area chart drawn as a grid of matching panels, one per
// series or per category. Each panel is an ordinary cartesian layout in its own rectangle; marks
// are keyed `facet-<panel>-…` and keep targets in the whole chart's terms, so clicking a bar in a
// category panel selects that point of the chart.
import { drawCallouts } from './layout-annotations.js';
import { layoutCartesian } from './layout-cartesian.js';
import { sameChartSelection, truncate, type FamilyResult, type LayoutCtx } from './layout-shared.js';
import { CHART_FACET_TYPES, chartSeriesColor } from './spec.js';
import type { ChartMark, ChartRect, ChartSelection, ChartSeries, ChartSpec } from './types.js';

/** The narrowest panel the automatic grid lays out, px (fewer panels go in a row below it). */
export const CHART_FACET_MIN_WIDTH = 140;
/** The shortest panel that reads well, title included, px (shorter ones warn `panels-small`). */
export const CHART_FACET_MIN_HEIGHT = 90;
const GAP_X = 16;
const GAP_Y = 14;

/** Why the chart's `facet` cannot be drawn (it is then drawn as one chart), or null. */
export function chartFacetProblem(spec: ChartSpec, visible: readonly ChartSeries[]): string | null {
	const facet = spec.facet;
	if (!facet) return null;
	if (!CHART_FACET_TYPES.includes(spec.type)) return `small multiples split bar, line and area charts; this is a ${spec.type} chart.`;
	if (facet.by === 'series' && visible.length < 2) return `small multiples by series need at least two visible series; this chart has ${visible.length}.`;
	if (facet.by === 'category' && spec.categories.length < 2) return `small multiples by category need at least two categories; this chart has ${spec.categories.length}.`;
	return null;
}

/**
 * The grid for `count` panels in a `width`-wide area: `columns` per row when they fit (each at
 * least CHART_FACET_MIN_WIDTH), else as many as fit; with `columns` null, as many as fit, spread
 * evenly over the rows. `narrowed` is set when asked-for columns did not fit.
 */
export function chartFacetGrid(count: number, columns: number | null, width: number): { columns: number; rows: number; narrowed: boolean } {
	const n = Math.max(1, count);
	const fit = Math.max(1, Math.floor((width + GAP_X) / (CHART_FACET_MIN_WIDTH + GAP_X)));
	let cols: number;
	let narrowed = false;
	if (columns !== null) {
		cols = Math.min(columns, n);
		if (cols > fit) {
			cols = fit;
			narrowed = true;
		}
	} else {
		cols = Math.min(n, fit);
		cols = Math.ceil(n / Math.ceil(n / cols));
	}
	return { columns: cols, rows: Math.ceil(n / cols), narrowed };
}

interface Panel {
	title: string;
	fill: string;
	target: ChartSelection;
	spec: ChartSpec;
	/** By category: the category this panel shows (its index 0); by series: -1. */
	category: number;
	/** By series: the panel's series id. */
	seriesId?: string;
	/** By series: the series is on the secondary axis (shared ranges are kept per axis). */
	secondary: boolean;
}

/** One category of a series, as a one-category series (index `i` becomes 0). */
function sliceSeries(s: ChartSeries, i: number, color: string): ChartSeries {
	const out: ChartSeries = { ...s, color, values: [s.values[i] ?? null] };
	delete out.x;
	delete out.sizes;
	delete out.trendlines;
	delete out.xErrorBars;
	if (s.pointColors) out.pointColors = [s.pointColors[i] ?? null];
	if (s.callouts) out.callouts = [s.callouts[i] ?? null];
	if (s.errorBars) {
		const e = s.errorBars;
		// Standard deviation and error are of the whole series, which one category cannot show.
		if (e.type === 'stddev' || e.type === 'stderr') delete out.errorBars;
		else out.errorBars = { ...e, ...(e.plus ? { plus: [e.plus[i] ?? null] } : {}), ...(e.minus ? { minus: [e.minus[i] ?? null] } : {}) };
	}
	return out;
}

function panelsOf(ctx: LayoutCtx, visible: readonly ChartSeries[]): Panel[] {
	const { spec, theme } = ctx;
	const { facet: _facet, ...rest } = spec;
	const sub = (series: ChartSeries[], categories: string[]): ChartSpec => ({
		...rest,
		title: '',
		subtitle: '',
		note: '',
		highlight: [],
		legend: { show: false, position: 'top' },
		varyColors: false,
		categories,
		series
	});
	if (spec.facet!.by === 'series')
		return visible.map((s) => {
			const color = chartSeriesColor(spec, spec.series.indexOf(s));
			const { axis: _axis, ...one } = s;
			return { title: s.name, fill: color, target: { kind: 'series', seriesId: s.id }, spec: sub([{ ...one, color }], spec.categories), category: -1, seriesId: s.id, secondary: s.axis === 'secondary' };
		});
	return spec.categories.map((c, i) => ({
		title: c,
		fill: theme.text,
		target: { kind: 'category', index: i },
		spec: sub(
			spec.series.map((s, si) => sliceSeries(s, i, chartSeriesColor(spec, si))),
			[c]
		),
		category: i,
		secondary: false
	}));
}

/** The chart's selection as the panel sees it (null when it is about another panel). */
function toPanel(selection: ChartSelection | null, panel: Panel): ChartSelection | null {
	if (!selection) return null;
	if (panel.category < 0) {
		if ((selection.kind === 'series' || selection.kind === 'point' || selection.kind === 'trendline') && selection.seriesId !== panel.seriesId) return null;
		return selection;
	}
	if (selection.kind === 'point') return selection.index === panel.category ? { ...selection, index: 0 } : null;
	if (selection.kind === 'category') return selection.index === panel.category ? { kind: 'category', index: 0 } : null;
	return selection;
}

/** A panel's mark target in the whole chart's terms. */
function fromPanel(target: ChartSelection, panel: Panel): ChartSelection {
	if (panel.category < 0) return target;
	if (target.kind === 'point') return { ...target, index: panel.category };
	if (target.kind === 'category') return { kind: 'category', index: panel.category };
	return target;
}

/**
 * Lays the chart's `facet` out as a grid of panels in `area`: a title over each (the series name
 * in its colour, or the category), category labels only along the outer edge, and one value range
 * for all when `sharedY` is set.
 */
export function layoutFacets(ctx: LayoutCtx, area: ChartRect, visible: readonly ChartSeries[]): FamilyResult {
	const { spec, theme, fs, measure } = ctx;
	const facet = spec.facet!;
	const horizontal = spec.orientation === 'horizontal';
	const panels = panelsOf(ctx, visible);
	const n = panels.length;
	const grid = chartFacetGrid(n, facet.columns, area.width);
	const cols = grid.columns;
	const rows = grid.rows;
	if (grid.narrowed)
		ctx.warn('panels-small', `${facet.columns} panels per row need ${facet.columns! * CHART_FACET_MIN_WIDTH + (facet.columns! - 1) * GAP_X} px and the chart is ${Math.round(area.width)} px wide, so they are drawn ${cols} per row.`);
	const pw = (area.width - GAP_X * (cols - 1)) / cols;
	const ph = (area.height - GAP_Y * (rows - 1)) / rows;
	if (ph < CHART_FACET_MIN_HEIGHT)
		ctx.warn('panels-small', `Each panel is ${Math.round(pw)} × ${Math.round(ph)} px, too small to read (aim for ${CHART_FACET_MIN_WIDTH} × ${CHART_FACET_MIN_HEIGHT} or more): make the chart taller, put more panels in a row, or split fewer series.`);
	const titleH = Math.round(fs * 1.6);
	const cell = (p: number) => ({ row: Math.floor(p / cols), col: p % cols, x: area.x + (p % cols) * (pw + GAP_X), y: area.y + Math.floor(p / cols) * (ph + GAP_Y) });
	const rectOf = (p: number): ChartRect => {
		const c = cell(p);
		return { x: c.x, y: c.y + titleH, width: pw, height: Math.max(1, ph - titleH) };
	};

	type Domains = { y: { min: number; max: number } | null; y2: { min: number; max: number } | null };
	const run = (panel: Panel, rect: ChartRect, domains: Domains | null, quiet: boolean) => {
		const marks: ChartMark[] = [];
		const selection = toPanel(ctx.selection, panel);
		const sub: LayoutCtx = {
			...ctx,
			spec: panel.spec,
			options: { ...ctx.options, valueDomain: domains?.y ?? null, valueDomain2: domains?.y2 ?? null, readout: undefined },
			marks,
			selection,
			isSelected: (target) => sameChartSelection(selection, target),
			seriesSelected: (id) => selection?.kind === 'series' && selection.seriesId === id,
			outline: (key, box) => marks.push({ kind: 'rect', key, role: 'selection', ...box, fill: 'none', stroke: theme.selection, strokeWidth: 1, radius: 3 }),
			warn: quiet ? () => {} : ctx.warn,
			directLabels: undefined
		};
		const result = layoutCartesian(sub, rect, panel.spec.series.filter((s) => !s.hidden));
		if (result.plot.width > 0) drawCallouts(sub, result.plot);
		return { marks, result };
	};

	// One value range for every panel: the union of each panel's own (per axis).
	let shared: { primary: Domains; secondary: Domains } | null = null;
	if (facet.sharedY) {
		const union = (into: { min: number; max: number } | null, d: [number, number] | undefined) =>
			!d || !Number.isFinite(d[0]) || !Number.isFinite(d[1]) ? into : into ? { min: Math.min(into.min, d[0]), max: Math.max(into.max, d[1]) } : { min: d[0], max: d[1] };
		shared = { primary: { y: null, y2: null }, secondary: { y: null, y2: null } };
		panels.forEach((panel, p) => {
			const { result } = run(panel, rectOf(p), null, true);
			const group = panel.secondary ? shared!.secondary : shared!.primary;
			group.y = union(group.y, result.valueScale?.domain);
			group.y2 = union(group.y2, result.valueScale2?.domain);
		});
	}

	let percent = false;
	panels.forEach((panel, p) => {
		const c = cell(p);
		const { marks, result } = run(panel, rectOf(p), shared ? (panel.secondary ? shared.secondary : shared.primary) : null, false);
		percent ||= !!result.percent;
		const bottom = p + cols >= n;
		const catEdge = horizontal ? c.col === 0 : bottom;
		const valueEdge = horizontal ? bottom : c.col === 0;
		const title = truncate(panel.title, pw, fs, measure);
		const selected = ctx.isSelected(panel.target);
		const tx = result.plot.width > 0 ? result.plot.x : c.x;
		ctx.marks.push({ kind: 'text', key: `facet-${p}-title`, role: 'facet-title', x: tx, y: c.y, text: title, anchor: 'start', baseline: 'top', size: fs, weight: 600, fill: panel.fill, target: panel.target, selected });
		if (selected) ctx.outline(`facet-${p}-title-selection`, { x: tx - 4, y: c.y - 3, width: measure(title, fs, 600) + 8, height: fs * 1.25 + 6 });
		for (const m of marks) {
			// A category panel's title already names its one category.
			if ((!catEdge || panel.category >= 0) && m.key.startsWith('tick-x-')) continue;
			if (!catEdge && m.key === 'axis-title-x') continue;
			if (!valueEdge && m.key === 'axis-title-y') continue;
			ctx.marks.push({ ...m, key: `facet-${p}-${m.key}`, ...(m.target ? { target: fromPanel(m.target, panel) } : {}) });
		}
	});
	return { plot: { ...area }, percent };
}
