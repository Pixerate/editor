/**
 * Chart paradigms offered as UI components (Pixerate/surreal-ui#38): engines that need more than an
 * SVG string. `chart-3d` draws a bar chart in 3-D with WebGL, so it runs as a sandboxed page
 * (`html-page`) built on the three kit (`@pixerate/editor/three-kit`), and its chrome (the camera
 * view picker) is ordinary UI that the host draws around the page in its own aesthetic.
 *
 * Like `uiComponents()`, each entry's `descriptor` is plain JSON in the shape of `UiDescriptor`
 * from `@pixerate/schemas`. This module imports neither three.js nor the kit: a host passes the
 * kit's text to `page()` (by the names in `descriptor.kits`), so the chart entry stays small.
 */

import { hashValue } from '../generation/hash.js';
import { validateJsonSchema, type JsonSchema } from '../tools/schema.js';
import { DEFAULT_CHART_PALETTE, DEFAULT_CHART_THEME, chartDataToTable, createChartSpec } from './spec.js';
import { describeChart } from './summary.js';
import type { ChartSpec, ChartTheme, ChartView3d } from './types.js';
import { chartPaletteWithAccent, tableFallback, type BarChartUiData, type ChartUiThemeMode, type UiColorRole, type UiChromePart, type UiComponentContract, type UiDescriptor, type UiEncoding, type UiEngineNeed, type UiFallback, type UiJsonValue } from './ui-components.js';

/** A paradigm's descriptor: a `UiDescriptor` with its chrome, kits and needs. */
export interface UiParadigmDescriptor extends UiDescriptor {
	chrome: UiChromePart[];
	kits: string[];
	needs: UiEngineNeed[];
}

export type ChartUiParadigmId = 'chart-3d';

/** The camera views a 3-D chart offers (its `view` state). */
export type Chart3dUiView = 'front' | 'angled' | 'top';

/** A 3-D chart's data: a bar chart's (`BarChartUiData`), plus the controlled camera view. */
export interface Chart3dUiData extends BarChartUiData {
	/** Where the camera looks from (default `angled`). */
	view?: Chart3dUiView;
}

/** Each camera view as azimuth and elevation (degrees) and bar depth. */
export const CHART_3D_UI_VIEWS: Readonly<Record<Chart3dUiView, ChartView3d>> = {
	front: { azimuth: 0, elevation: 6, depth: 1 },
	angled: { azimuth: 28, elevation: 22, depth: 1 },
	top: { azimuth: 12, elevation: 62, depth: 1 }
};

const VIEW_LABELS: Record<Chart3dUiView, string> = { front: 'Front', angled: 'Angled', top: 'From above' };

export interface ChartUiPageOptions {
	/** Which default colours to use (default `light`). */
	theme?: ChartUiThemeMode;
	/** Colour role → CSS colour, over the theme's defaults (as for `ChartUiComponent.render`). */
	colors?: Partial<Record<UiColorRole, string>>;
	/** Kit name (from `descriptor.kits`) → the kit's script, e.g. `{ 'three-kit': THREE_KIT }`. */
	kits: Readonly<Record<string, string>>;
}

/** A paradigm offered as a UI component: an engine page, its chrome and its fallback. */
export interface ChartUiParadigm {
	id: ChartUiParadigmId;
	title: string;
	description: string;
	descriptor: UiParadigmDescriptor;
	/** Each role in `descriptor.contract.colorRoles` → which chart colours it drives. */
	colorRoleUse: Record<UiColorRole, string>;
	/** The colours used for roles a page does not pass, per theme. */
	defaultColors: Record<ChartUiThemeMode, Record<UiColorRole, string>>;
	/**
	 * The engine as a standalone HTML document for a sandboxed frame (`sandbox="allow-scripts"`):
	 * it inlines the kits it names and loads nothing from the network (its CSP allows no requests).
	 * It fills the frame and follows the page messages of `@pixerate/schemas` (`PageMessage`):
	 * - host → page: `control` (`id` a state field such as `view`), `theme` (`mode`, and role
	 *   colours as `tokens`, by role name or `--role`);
	 * - page → host: `ready` once drawn, `error` when it can't draw (no WebGL: show the fallback).
	 * Throws on invalid data or a missing kit, saying which.
	 */
	page(data: unknown, options: ChartUiPageOptions): string;
	/** The same data as a `table`, for where the engine can't run. Throws on invalid data. */
	fallback(data: unknown): UiFallback;
}

/** Bump when the page's drawing changes in a way its contract and example do not show. */
export const CHART_UI_PARADIGM_RENDER_VERSIONS: Readonly<Record<ChartUiParadigmId, number>> = { 'chart-3d': 1 };

const NUMBER: JsonSchema = { type: 'number', description: 'A finite number.' };
const VIEWS = Object.keys(CHART_3D_UI_VIEWS) as Chart3dUiView[];

const CHART_3D_PROPS: JsonSchema = {
	type: 'object',
	properties: {
		categories: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 60, description: 'Category labels along the floor, in order.' },
		series: {
			type: 'array',
			minItems: 1,
			maxItems: 8,
			description: 'One bar per category for each series; several series stand side by side in each category.',
			items: {
				type: 'object',
				properties: {
					name: { type: 'string', description: 'Series name.' },
					values: { type: 'array', items: NUMBER, description: 'One value per category, in category order.' }
				},
				required: ['name', 'values'],
				additionalProperties: false
			}
		},
		title: { type: 'string', description: 'Title drawn above the chart and used as its accessible name.' },
		unit: { type: 'string', description: 'Written after every tick and value, e.g. "%" or " kWh".' },
		view: { type: 'string', enum: VIEWS, description: 'Where the camera looks from (default "angled").' }
	},
	required: ['categories', 'series'],
	additionalProperties: false
};

const CHART_3D_EXAMPLE: Chart3dUiData = {
	title: 'Quarterly revenue',
	unit: 'k',
	categories: ['Q1', 'Q2', 'Q3', 'Q4'],
	series: [
		{ name: '2025', values: [120, 135, 128, 160] },
		{ name: '2026', values: [140, 152, 149, 181] }
	],
	view: 'angled'
};

const DARK = { surface: '#0f172a', ink: '#e2e8f0', inkMuted: '#94a3b8', border: '#334155' } as const;
const ROLES: UiColorRole[] = ['surface', 'ink', 'ink-muted', 'border', 'accent'];

const CHART_3D_DEFAULTS: Record<ChartUiThemeMode, Record<UiColorRole, string>> = {
	light: { surface: DEFAULT_CHART_THEME.surface, ink: DEFAULT_CHART_THEME.text, 'ink-muted': DEFAULT_CHART_THEME.mutedText, border: DEFAULT_CHART_THEME.grid, accent: DEFAULT_CHART_PALETTE[0]! },
	dark: { surface: DARK.surface, ink: DARK.ink, 'ink-muted': DARK.inkMuted, border: DARK.border, accent: DEFAULT_CHART_PALETTE[7]! }
};

/** How to read a 3-D chart. */
export const CHART_UI_PARADIGM_ENCODINGS: Readonly<Record<ChartUiParadigmId, readonly UiEncoding[]>> = {
	'chart-3d': [
		{ channel: 'Bar height', field: 'series[].values[]', meaning: "Each bar's height is its value, measured from the floor against the axis on the back wall." },
		{ channel: 'Position along the floor', field: 'categories[]', meaning: 'Bars stand in category order, left to right.' },
		{ channel: 'Bar colour', field: 'series[].name', meaning: "Each series has its own colour; a category's bars stand side by side, in series order." },
		{ channel: 'Camera view', field: 'view', meaning: 'Where the chart is seen from; it changes the picture, not the values.' },
		{ channel: 'Perspective, light and shadow', meaning: 'Farther bars look smaller and bars cast shadows; compare heights against the axis, not by eye.', decoration: true }
	]
};

const CHART_3D_CHROME: UiChromePart[] = [{ implements: 'toggle-group', role: 'View', binds: 'view', labels: { ...VIEW_LABELS } }];

function checkData(id: string, data: unknown, schema: JsonSchema): void {
	const errors = validateJsonSchema(data, schema);
	if (errors.length) throw new Error(`${id}: invalid data: ${errors.map((e) => `${e.path || '/'} ${e.message}`).join('; ')}`);
	const d = data as BarChartUiData;
	for (const s of d.series) {
		if (s.values.length !== d.categories.length) throw new Error(`${id}: series "${s.name}" has ${s.values.length} values for ${d.categories.length} categories; give one value per category.`);
	}
}

/** Role colours for a theme, with the given colours over the defaults (unknown roles ignored). */
export function chart3dUiColors(theme: ChartUiThemeMode = 'light', colors: Partial<Record<UiColorRole, string>> = {}): Record<UiColorRole, string> {
	const out = { ...CHART_3D_DEFAULTS[theme] };
	for (const [role, color] of Object.entries(colors)) if (ROLES.includes(role) && typeof color === 'string' && color.trim()) out[role] = color.trim();
	return out;
}

/**
 * The chart spec a 3-D chart page draws: the data as a bar chart seen from its `view`, in the role
 * colours. Shared by `page()` and the three kit's `mountChart3d`, so both draw the same chart.
 */
export function chart3dUiSpec(data: Chart3dUiData, colors: Record<UiColorRole, string>): { spec: ChartSpec; theme: Partial<ChartTheme> } {
	const base = createChartSpec({ type: 'bar' });
	const spec = createChartSpec({
		type: 'bar',
		title: data.title ?? '',
		categories: [...data.categories],
		series: data.series.map((s, i) => ({ id: `s${i + 1}`, name: s.name, values: [...s.values] })),
		palette: chartPaletteWithAccent(colors.accent ?? DEFAULT_CHART_PALETTE[0]!),
		legend: { ...base.legend, show: data.series.length > 1 },
		yAxis: { ...base.yAxis, format: data.unit ? { suffix: data.unit } : {} },
		view3d: { ...CHART_3D_UI_VIEWS[data.view ?? 'angled'] }
	});
	const theme: Partial<ChartTheme> = { background: colors.surface!, surface: colors.surface!, text: colors.ink!, mutedText: colors['ink-muted']!, axis: colors['ink-muted']!, grid: colors.border! };
	return { spec, theme };
}

/** JSON safe inside a `<script>` element. */
function scriptJson(value: unknown): string {
	return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** A kit's script, safe inside a `<script>` element. */
function scriptText(code: string): string {
	return code.replace(/<\/script/gi, '<\\/script');
}

function chart3dPage(data: Chart3dUiData, options: ChartUiPageOptions): string {
	const kit = options.kits['three-kit'];
	if (typeof kit !== 'string' || !kit.includes('pixerateThree')) throw new Error('chart-3d: pass the three kit as kits["three-kit"] (THREE_KIT from @pixerate/editor/three-kit).');
	const theme = options.theme ?? 'light';
	const colors = chart3dUiColors(theme, options.colors);
	const spec = chart3dUiSpec(data, colors).spec;
	const label = data.title || describeChart(spec);
	const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
	return [
		'<!doctype html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8">',
		`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:">`,
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		`<title>${escape(label)}</title>`,
		'<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}#chart{position:relative;width:100%;height:100%;outline:none}</style>',
		'</head>',
		'<body>',
		`<div id="chart" data-picture tabindex="0" role="img" aria-label="${escape(label)}"></div>`,
		`<script>${scriptText(kit)}</script>`,
		`<script>pixerateThree.mountChart3d(document.getElementById('chart'), ${scriptJson({ data, theme, colors: options.colors ?? {} })});</script>`,
		'</body>',
		'</html>',
		''
	].join('\n');
}

function chart3dParadigm(): Omit<ChartUiParadigm, 'descriptor'> & { contract: UiComponentContract; example: Chart3dUiData } {
	const contract: UiComponentContract = {
		props: CHART_3D_PROPS as Record<string, UiJsonValue>,
		state: [{ name: 'view', schema: { type: 'string', enum: VIEWS }, event: 'viewChange', description: 'Where the camera looks from; the View chrome shows and sets it.' }],
		events: [{ name: 'viewChange', payload: { type: 'object', properties: { view: { type: 'string', enum: VIEWS } }, required: ['view'] }, description: 'The camera view was picked.' }],
		a11y: {
			role: 'img',
			keyboard: { ArrowRight: 'Focus the next category', ArrowLeft: 'Focus the previous category', ArrowDown: 'Focus the next series', ArrowUp: 'Focus the previous series', Home: 'Focus the first category', End: 'Focus the last category', Escape: 'Clear the focus' },
			labelFrom: 'content'
		},
		colorRoles: [...ROLES],
		motion: false,
		sizing: { mode: 'fill', minWidth: 240, minHeight: 180 }
	};
	return {
		id: 'chart-3d',
		title: '3-D bar chart',
		description: 'Bars standing on a floor in 3-D, one colour per series, seen from a camera view the reader picks; drawn with WebGL, with a table where it cannot run.',
		contract,
		example: CHART_3D_EXAMPLE,
		colorRoleUse: {
			surface: 'Background behind the chart.',
			ink: 'Title and category labels.',
			'ink-muted': 'Axis ticks.',
			border: 'Grid lines on the floor and back wall.',
			accent: 'The first series; further series take the next colours of the categorical chart palette.'
		},
		defaultColors: { light: { ...CHART_3D_DEFAULTS.light }, dark: { ...CHART_3D_DEFAULTS.dark } },
		page(data: unknown, options: ChartUiPageOptions): string {
			checkData('chart-3d', data, CHART_3D_PROPS);
			return chart3dPage(data as Chart3dUiData, options);
		},
		fallback(data: unknown): UiFallback {
			checkData('chart-3d', data, CHART_3D_PROPS);
			const d = data as Chart3dUiData;
			const [head, ...rows] = chartDataToTable({ categories: d.categories, series: d.series.map((s, i) => ({ id: `s${i + 1}`, name: s.name, values: [...s.values] })) });
			const title = d.title?.trim();
			const unit = d.unit?.trim();
			return tableFallback({ caption: unit ? `${title || 'Values'} (${unit})` : title || undefined, columns: head!.map((h) => String(h ?? '')), rows, rowHeaders: true });
		}
	};
}

/** The kit text that stands in for a kit in the content hash: the page's own markup, not the kit's build. */
const KIT_PLACEHOLDER = { 'three-kit': 'pixerateThree' } as const;

let cache: ChartUiParadigm[] | null = null;

/**
 * The chart paradigms offered as UI components (group `paradigm`): `chart-3d`, a bar chart drawn in
 * 3-D with WebGL on a sandboxed page. Each descriptor names its `kits` (`three-kit`), what it
 * `needs` (`script`, `webgl`), its `chrome` (a `toggle-group` bound to the `view` state, so the
 * host draws the view picker in its own aesthetic), its `fallback` (`table`) and `encodings`.
 *
 * `descriptor.contentHash` hashes the id, render version, contract, platforms, example, the
 * example's page in light and dark (with a stand-in for the kit, whose own version is
 * `THREE_KIT_VERSION`), its fallback, encodings, chrome, kits and needs.
 */
export function uiParadigms(): ChartUiParadigm[] {
	if (!cache) {
		cache = [chart3dParadigm()].map(({ contract, example, ...rest }) => {
			const platforms = ['html-page' as const];
			const pages = (['light', 'dark'] as const).map((theme) => rest.page(example, { theme, kits: KIT_PLACEHOLDER }));
			const fallback = rest.fallback(example);
			const encodings = CHART_UI_PARADIGM_ENCODINGS[rest.id].map((e) => ({ ...e }));
			const chrome = CHART_3D_CHROME.map((c) => ({ ...c, ...(c.labels ? { labels: { ...c.labels } } : {}) }));
			const kits = ['three-kit'];
			const needs: UiEngineNeed[] = ['script', 'webgl'];
			const contentHash = hashValue({ id: rest.id, renderVersion: CHART_UI_PARADIGM_RENDER_VERSIONS[rest.id], contract, platforms, example, pages, fallback, encodings, chrome, kits, needs });
			const descriptor: UiParadigmDescriptor = {
				implements: rest.id,
				group: 'paradigm',
				contract,
				platforms,
				example: example as unknown as Record<string, UiJsonValue>,
				fallback: fallback.implements,
				encodings,
				chrome,
				kits,
				needs,
				contentHash
			};
			return { ...rest, descriptor };
		});
	}
	const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
	return cache.map((c) => ({ ...c, descriptor: clone(c.descriptor), colorRoleUse: { ...c.colorRoleUse }, defaultColors: clone(c.defaultColors) }));
}
