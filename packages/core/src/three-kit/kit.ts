/**
 * The three kit's runtime (Pixerate/surreal-ui#38, the strings-only 3-D bundle of #795): bundled
 * by `scripts/build-three-kit.mjs`, with three.js, into one minified IIFE (`THREE_KIT`) that sets
 * `window.pixerateThree` in a sandboxed page. Everything here comes from `../three` and the chart
 * paradigms; the only page code is `mountChart3d`, which fills an element with a 3-D chart, its
 * labels, focus and tooltip, and talks to the host with `PageMessage`s.
 *
 * Not imported by any entry: `@pixerate/editor/three-kit` exports the built bundle as a string.
 */
import { describeChart } from '../chart/summary.js';
import type { ChartSelection, ChartSpec } from '../chart/types.js';
import { CHART_3D_UI_VIEWS, chart3dUiColors, chart3dUiSpec, type Chart3dUiData, type Chart3dUiView } from '../chart/ui-paradigms.js';
import type { ChartUiThemeMode, UiColorRole } from '../chart/ui-components.js';
import { chartTooltipFor, describeChartSelectionIn, nextChart3dFocus, renderChart3d, type Chart3dLabel, type Chart3dRenderer } from '../three/index.js';

/** The kit's own version, bumped when its exports or the page contract change. */
export const KIT_VERSION = '1.0.0';

export interface MountChart3dInput {
	/** The chart's data, as `chart-3d` takes it (`Chart3dUiData`). */
	data: Chart3dUiData;
	/** Light or dark default colours (default light). */
	theme?: ChartUiThemeMode;
	/** Role colours over the theme's defaults. */
	colors?: Partial<Record<UiColorRole, string>>;
}

export interface Chart3dMount {
	/** Looks from another camera view and draws again. */
	setView(view: Chart3dUiView): void;
	/** Changes the colour mode and role colours and draws again. */
	setTheme(mode: ChartUiThemeMode, colors?: Partial<Record<UiColorRole, string>>): void;
	/** Whether WebGL drew the chart (false: show the fallback). */
	readonly drawn: boolean;
	destroy(): void;
}

const VIEWS = Object.keys(CHART_3D_UI_VIEWS) as Chart3dUiView[];

/** Sends a `PageMessage` to the host frame, if there is one. */
function post(message: Record<string, unknown>): void {
	if (typeof window === 'undefined' || window.parent === window) return;
	window.parent.postMessage({ v: 1, ...message }, '*');
}

/** Whether this browser gives out a WebGL context. */
function hasWebgl(): boolean {
	try {
		const c = document.createElement('canvas');
		return !!(c.getContext('webgl2') || c.getContext('webgl'));
	} catch {
		return false;
	}
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	e.style.cssText = css;
	return e;
}

/**
 * Fills `host` with a 3-D bar chart drawn from `input.data`: a WebGL canvas drawn once per change
 * (no animation loop), its labels as HTML on top, a tooltip and a spoken description for the focused
 * bar (point at it, or focus the element and use the arrow keys), and redraws on resize.
 *
 * As a page in a frame it follows `PageMessage` (`v: 1`): it answers `control` (`id: 'view'`) and
 * `theme` (`mode`, role colours in `tokens` by role or `--role` / `--sui-role`), and sends `ready`
 * when drawn or `error` when it can't draw (no WebGL), so the host shows the fallback.
 */
function mountChart3d(host: HTMLElement, input: MountChart3dInput): Chart3dMount {
	const data: Chart3dUiData = { ...input.data, series: input.data.series.map((s) => ({ ...s, values: [...s.values] })) };
	let mode: ChartUiThemeMode = input.theme ?? 'light';
	let colors: Partial<Record<UiColorRole, string>> = { ...(input.colors ?? {}) };
	if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
	const canvas = el('canvas', 'position:absolute;inset:0;width:100%;height:100%;display:block');
	const layer = el('div', 'position:absolute;inset:0;pointer-events:none;font:12px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif');
	const tip = el('div', 'position:absolute;pointer-events:none;display:none;padding:4px 8px;border-radius:6px;font:12px/1.35 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.18);white-space:nowrap;transform:translate(-50%,-100%)');
	const live = el('p', 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);margin:0');
	live.setAttribute('aria-live', 'polite');
	host.append(canvas, layer, tip, live);

	let view: Chart3dRenderer | null = null;
	let spec: ChartSpec | null = null;
	let palette: Record<UiColorRole, string> = chart3dUiColors(mode, colors);
	let focus: ChartSelection | null = null;
	let drawn = false;

	const size = () => ({ width: Math.max(1, Math.round(host.clientWidth || 480)), height: Math.max(1, Math.round(host.clientHeight || 300)) });

	const paintLabels = (labels: readonly Chart3dLabel[]) => {
		layer.textContent = '';
		for (const l of labels) {
			const span = el(
				'span',
				`position:absolute;white-space:nowrap;left:${l.x}px;top:${l.y}px;transform:translate(${l.anchor === 'middle' ? '-50%' : l.anchor === 'end' ? '-100%' : '0'},-50%);` +
					`color:${l.kind === 'tick' ? palette['ink-muted'] : palette.ink};font-size:${l.kind === 'title' ? 15 : l.kind === 'tick' ? 11 : 12}px;font-weight:${l.kind === 'title' || l.focused ? 600 : 400}`
			);
			span.textContent = l.text;
			layer.append(span);
		}
	};

	const fail = (message: string) => {
		drawn = false;
		view?.dispose();
		view = null;
		layer.textContent = '';
		post({ type: 'error', message });
	};

	const draw = () => {
		view?.dispose();
		view = null;
		palette = chart3dUiColors(mode, colors);
		const built = chart3dUiSpec(data, palette);
		spec = built.spec;
		host.setAttribute('aria-label', data.title || describeChart(spec));
		host.style.background = palette.surface ?? '';
		if (!hasWebgl()) return fail('This browser has no WebGL, so the 3-D chart cannot be drawn.');
		try {
			view = renderChart3d(canvas, spec, { ...size(), theme: built.theme });
			if (focus) view.focus(focus);
			view.render();
			paintLabels(view.labels());
			drawn = true;
		} catch (e) {
			fail(e instanceof Error ? e.message : String(e));
		}
	};

	const show = (next: ChartSelection | null) => {
		if (!view || !spec) return;
		focus = next;
		view.focus(next);
		view.render();
		paintLabels(view.labels());
		live.textContent = next ? describeChartSelectionIn(spec, next) : '';
		const at = next ? view.anchor(next) : null;
		const t = next && next.kind === 'point' && at ? chartTooltipFor(spec, next.index, next.seriesId, at) : null;
		if (!t) {
			tip.style.display = 'none';
			return;
		}
		tip.textContent = '';
		tip.style.cssText += `;display:block;left:${t.x}px;top:${t.y - 8}px;background:${palette.surface};color:${palette.ink};border:1px solid ${palette.border}`;
		const head = el('div', 'font-weight:600');
		head.textContent = t.title;
		tip.append(head);
		for (const item of t.items) {
			const row = el('div', 'display:flex;align-items:center;gap:6px');
			row.append(el('span', `display:inline-block;width:8px;height:8px;border-radius:2px;background:${item.color}`));
			row.append(document.createTextNode(`${item.name}: ${item.text}`));
			tip.append(row);
		}
	};
	const same = (a: ChartSelection | null, b: ChartSelection | null) => JSON.stringify(a) === JSON.stringify(b);

	const onMove = (e: PointerEvent) => {
		if (!view) return;
		const box = host.getBoundingClientRect();
		const next = view.pick(e.clientX - box.left, e.clientY - box.top);
		if (!same(next, focus)) show(next);
	};
	const onLeave = () => show(null);
	const onKey = (e: KeyboardEvent) => {
		if (!view) return;
		const next = nextChart3dFocus(view.layout, focus, e.key);
		if (next === undefined) return;
		e.preventDefault();
		show(next);
	};
	host.addEventListener('pointermove', onMove);
	host.addEventListener('pointerleave', onLeave);
	host.addEventListener('keydown', onKey);

	const setView = (v: Chart3dUiView) => {
		if (!VIEWS.includes(v) || data.view === v) return;
		data.view = v;
		focus = null;
		tip.style.display = 'none';
		draw();
	};
	const setTheme = (m: ChartUiThemeMode, c?: Partial<Record<UiColorRole, string>>) => {
		mode = m === 'dark' ? 'dark' : 'light';
		if (c) colors = { ...colors, ...c };
		draw();
	};

	const onMessage = (e: MessageEvent) => {
		const m = e.data as { v?: number; type?: string; id?: string; value?: unknown; mode?: string; tokens?: Record<string, string> } | null;
		if (!m || m.v !== 1) return;
		if (m.type === 'control' && m.id === 'view' && typeof m.value === 'string') setView(m.value as Chart3dUiView);
		else if (m.type === 'theme') {
			const roles: Partial<Record<UiColorRole, string>> = {};
			for (const [k, v] of Object.entries(m.tokens ?? {})) if (typeof v === 'string') roles[k.replace(/^--(?:sui-)?/, '')] = v;
			setTheme(m.mode === 'dark' ? 'dark' : 'light', roles);
		}
	};
	window.addEventListener('message', onMessage);

	let last = size();
	const ro =
		typeof ResizeObserver === 'undefined'
			? null
			: new ResizeObserver(() => {
					const next = size();
					if (!view || (next.width === last.width && next.height === last.height)) return;
					last = next;
					view.resize(next.width, next.height);
					view.render();
					paintLabels(view.labels());
				});
	ro?.observe(host);

	draw();
	if (drawn) post({ type: 'ready' });

	return {
		setView,
		setTheme,
		get drawn() {
			return drawn;
		},
		destroy() {
			ro?.disconnect();
			window.removeEventListener('message', onMessage);
			host.removeEventListener('pointermove', onMove);
			host.removeEventListener('pointerleave', onLeave);
			host.removeEventListener('keydown', onKey);
			view?.dispose();
			view = null;
			canvas.remove();
			layer.remove();
			tip.remove();
			live.remove();
		}
	};
}

const kit = Object.freeze({
	version: KIT_VERSION,
	mountChart3d,
	renderChart3d,
	views: CHART_3D_UI_VIEWS
});

(globalThis as unknown as { pixerateThree: typeof kit }).pixerateThree = kit;
