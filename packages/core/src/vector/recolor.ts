/**
 * Recolour artwork (#573): list every colour a vector document uses, map
 * colours to new ones (exactly, or keeping each colour's tint, lightness or
 * hue), and reduce the artwork to a few colours.
 *
 * Everything works on the stored colour fields of nodes, visited by
 * `mapVectorNodeColors`: fills and strokes (shorthand and paint stacks, solid
 * colours, gradient stops, mesh and freeform points, brushstroke paint), text
 * run fills, lens tints, frame fills, instance overrides and the colour
 * parameters of effects and filters. Derived nodes (blend steps, symbol art
 * shown by instances) are left out; recolour the blend keys or the symbol.
 *
 * The Swift port (`PixerateVector/Recolor.swift`) follows this file line by
 * line: keep them in step.
 */
import { normalizeTokenColor } from '../tokens/color.js';
import { linearToSrgb, srgbToLinear } from '../color/convert.js';
import type { VectorNode } from './types.js';

/** Where a colour is used, e.g. `fill`, `stroke-gradient`, `text`, `effect`. */
export type VectorColorRole =
	| 'fill'
	| 'fill-gradient'
	| 'fill-mesh'
	| 'fill-freeform'
	| 'stroke'
	| 'stroke-gradient'
	| 'stroke-mesh'
	| 'stroke-freeform'
	| 'brush'
	| 'text'
	| 'text-gradient'
	| 'lens'
	| 'frame'
	| 'frame-gradient'
	| 'effect'
	| 'filter'
	| 'background';

export interface VectorColorUse {
	/** The colour as a lowercase hex (`#rrggbb`, or `#rrggbbaa` when not opaque), or the text as written when it is not hex or rgb(). */
	hex: string;
	/** How many colour fields hold it. */
	uses: number;
	/** The nodes using it, in document order. */
	nodeIds: string[];
	/** Where it is used, in first-seen order. */
	roles: VectorColorRole[];
	/** The id of the global colour it is, when it is one (`vector.listColors`). */
	global?: string;
}

/** How `recolorVectorNodes` turns a matched colour into its new one. */
export type VectorRecolorPreserve = 'exact' | 'tint' | 'lightness' | 'hue';

export const VECTOR_RECOLOR_PRESERVE_MODES: readonly VectorRecolorPreserve[] = ['exact', 'tint', 'lightness', 'hue'];

export interface VectorRecolorEntry {
	from: string;
	to: string;
}

export interface VectorRecolorOptions {
	/**
	 * `exact` (default): matched colours become `to`. `tint`: shift each matched colour by the
	 * difference between `from` and `to`, so lighter and darker variants stay lighter and darker.
	 * `lightness`: take `to`'s hue and chroma, keep each colour's lightness. `hue`: take `to`'s
	 * hue, keep each colour's lightness and chroma.
	 */
	preserve?: VectorRecolorPreserve;
	/** OKLab distance within which a colour matches `from` (0, the default, matches only that colour; 0.1 catches near shades). */
	tolerance?: number;
}

const SKIP = new Set(['', 'none', 'transparent', 'currentcolor', 'inherit']);

/** The key a colour is listed and matched under; null for no colour (`none`, `transparent`, a `url(...)`). */
export function vectorColorKey(color: unknown): string | null {
	if (typeof color !== 'string') return null;
	const text = color.trim().toLowerCase();
	if (SKIP.has(text) || text.startsWith('url(') || text.startsWith('var(')) return null;
	return normalizeTokenColor(text) ?? text;
}

type Visit = (color: string, role: VectorColorRole) => string;
type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Visits a colour string; returns the replacement (or the same string). */
function visitColor(color: unknown, role: VectorColorRole, fn: Visit): unknown {
	if (typeof color !== 'string' || vectorColorKey(color) === null) return color;
	return fn(color, role);
}

/** Maps an array, keeping it (by identity) when nothing changed. */
function mapArray<T>(list: readonly T[], fn: (item: T) => T): T[] {
	let changed = false;
	const out = list.map((item) => {
		const next = fn(item);
		if (next !== item) changed = true;
		return next;
	});
	return changed ? out : (list as T[]);
}

/** Replaces keys of an object, keeping it (by identity) when nothing changed. */
function patch<T extends Json>(obj: T, changes: Json): T {
	for (const [k, v] of Object.entries(changes)) {
		if (obj[k] !== v) return { ...obj, ...changes };
	}
	return obj;
}

/** A paint: a colour string, a gradient (stops), a mesh (colors) or a freeform gradient (points). */
function visitPaint(paint: unknown, base: 'fill' | 'stroke' | 'text' | 'frame', fn: Visit): unknown {
	if (typeof paint === 'string') return visitColor(paint, base, fn);
	if (!isObject(paint)) return paint;
	const gradientRole = `${base}-gradient` as VectorColorRole;
	if (Array.isArray(paint.stops)) {
		return patch(paint, {
			stops: mapArray(paint.stops as unknown[], (s) => (isObject(s) ? patch(s, { color: visitColor(s.color, gradientRole, fn) }) : s))
		});
	}
	if (paint.type === 'mesh' && Array.isArray(paint.colors)) {
		const role = (base === 'stroke' ? 'stroke-mesh' : 'fill-mesh') as VectorColorRole;
		return patch(paint, { colors: mapArray(paint.colors as unknown[], (c) => visitColor(c, role, fn)) });
	}
	if (paint.type === 'freeform' && Array.isArray(paint.points)) {
		const role = (base === 'stroke' ? 'stroke-freeform' : 'fill-freeform') as VectorColorRole;
		return patch(paint, {
			points: mapArray(paint.points as unknown[], (p) => (isObject(p) ? patch(p, { color: visitColor(p.color, role, fn) }) : p))
		});
	}
	return paint;
}

/** A brushstroke's paint: `{type:'color', color}` or `{type:'gradient', stops}`; the tokens `paint` and `secondary` are not colours. */
function visitBrushPaint(paint: unknown, fn: Visit): unknown {
	if (!isObject(paint)) return paint;
	const brushColor = (c: unknown) => (c === 'paint' || c === 'secondary' ? c : visitColor(c, 'brush', fn));
	if (paint.type === 'color') return patch(paint, { color: brushColor(paint.color) });
	if (paint.type === 'gradient' && Array.isArray(paint.stops)) {
		return patch(paint, { stops: mapArray(paint.stops as unknown[], (s) => (isObject(s) ? patch(s, { color: brushColor(s.color) }) : s)) });
	}
	return paint;
}

function visitLayers(layers: unknown, base: 'fill' | 'stroke', fn: Visit): unknown {
	if (!Array.isArray(layers)) return layers;
	return mapArray(layers, (layer) => {
		if (!isObject(layer)) return layer;
		const changes: Json = { paint: visitPaint(layer.paint, base, fn) };
		if (isObject(layer.brush)) changes.brush = patch(layer.brush, { paint: visitBrushPaint(layer.brush.paint, fn) });
		return patch(layer, changes);
	});
}

const EFFECT_COLOR_KEYS = ['color', 'fillColor', 'strokeColor'];

function visitParams(list: unknown, role: 'effect' | 'filter', fn: Visit): unknown {
	if (!Array.isArray(list)) return list;
	return mapArray(list, (item) => {
		if (!isObject(item) || !isObject(item.params)) return item;
		const changes: Json = {};
		for (const key of EFFECT_COLOR_KEYS) if (key in item.params) changes[key] = visitColor(item.params[key], role, fn);
		return patch(item, { params: patch(item.params, changes) });
	});
}

/**
 * Maps every stored colour of one node (not its children) through `fn`,
 * returning the same node when nothing changed.
 */
export function mapVectorNodeColors(node: VectorNode, fn: Visit): VectorNode {
	const n = node as unknown as Json;
	const changes: Json = {};
	// With a paint stack, the shorthand mirrors the stack's top layer: map the stack, then the
	// shorthand through what the stack's colours became, so each colour is visited once.
	for (const [short, stack] of [['fill', 'fills'], ['stroke', 'strokes']] as const) {
		if (Array.isArray(n[stack])) {
			const seen = new Map<string, string>();
			changes[stack] = visitLayers(n[stack], short, (color, role) => {
				const next = fn(color, role);
				seen.set(color, next);
				return next;
			});
			if (short in n) changes[short] = visitPaint(n[short], short, (color) => seen.get(color) ?? color);
		} else if (short in n) {
			changes[short] = visitPaint(n[short], short, fn);
		}
	}
	if (Array.isArray(n.runs)) {
		changes.runs = mapArray(n.runs as unknown[], (run) => (isObject(run) && 'fill' in run ? patch(run, { fill: visitPaint(run.fill, 'text', fn) }) : run));
	}
	if (isObject(n.lens) && 'color' in n.lens) changes.lens = patch(n.lens, { color: visitColor(n.lens.color, 'lens', fn) });
	if (isObject(n.frame) && 'fill' in n.frame) changes.frame = patch(n.frame, { fill: visitPaint(n.frame.fill, 'frame', fn) });
	if (isObject(n.overrides)) {
		const o: Json = {};
		if ('fill' in n.overrides) o.fill = visitPaint(n.overrides.fill, 'fill', fn);
		if ('stroke' in n.overrides) o.stroke = visitPaint(n.overrides.stroke, 'stroke', fn);
		changes.overrides = patch(n.overrides, o);
	}
	if ('effects' in n) changes.effects = visitParams(n.effects, 'effect', fn);
	if ('filters' in n) changes.filters = visitParams(n.filters, 'filter', fn);
	return patch(n, changes) as unknown as VectorNode;
}

/** Depth-first over nodes and group children, skipping generated blend steps. */
function walk(nodes: readonly VectorNode[], fn: (node: VectorNode) => void): void {
	for (const node of nodes) {
		if ((node as { blendStep?: boolean }).blendStep) continue;
		fn(node);
		const children = (node as { children?: VectorNode[] }).children;
		if (node.type === 'group' && Array.isArray(children)) walk(children, fn);
	}
}

/**
 * Every colour used by `nodes` (and their descendants), most used first
 * (then by hex). `background` adds the document background.
 */
export function collectVectorColors(nodes: readonly VectorNode[], options: { background?: string } = {}): VectorColorUse[] {
	const map = new Map<string, VectorColorUse>();
	const order: string[] = [];
	const add = (color: string, role: VectorColorRole, id: string | null) => {
		const key = vectorColorKey(color);
		if (key === null) return;
		let entry = map.get(key);
		if (!entry) {
			entry = { hex: key, uses: 0, nodeIds: [], roles: [] };
			map.set(key, entry);
			order.push(key);
		}
		entry.uses++;
		if (id !== null && !entry.nodeIds.includes(id)) entry.nodeIds.push(id);
		if (!entry.roles.includes(role)) entry.roles.push(role);
	};
	if (options.background !== undefined) add(options.background, 'background', null);
	walk(nodes, (node) => {
		mapVectorNodeColors(node, (color, role) => {
			add(color, role, node.id);
			return color;
		});
	});
	return order
		.map((key) => map.get(key)!)
		.sort((a, b) => b.uses - a.uses || (a.hex < b.hex ? -1 : a.hex > b.hex ? 1 : 0));
}

// --- Colour maths (OKLab), kept self-contained so the Swift port can match it exactly ---

interface Lab {
	l: number;
	a: number;
	b: number;
	alpha: number;
}

/** OKLab of a colour key (`#rrggbb` / `#rrggbbaa`); null for anything else. */
function labOf(key: string): Lab | null {
	if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(key)) return null;
	const ch = (i: number) => parseInt(key.slice(i, i + 2), 16) / 255;
	const lr = srgbToLinear(ch(1));
	const lg = srgbToLinear(ch(3));
	const lb = srgbToLinear(ch(5));
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	return {
		l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
		alpha: key.length === 9 ? ch(7) : 1
	};
}

/** `#rrggbb` (or `#rrggbbaa`) of an OKLab colour, channels clamped to sRGB. */
function hexOf(lab: Lab): string {
	const l_ = lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
	const m_ = lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
	const s_ = lab.l - 0.0894841775 * lab.a - 1.291485548 * lab.b;
	const l = l_ * l_ * l_;
	const m = m_ * m_ * m_;
	const s = s_ * s_ * s_;
	const rgb = [
		linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
	];
	const byte = (v: number) => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 255);
	const hex2 = (v: number) => byte(v).toString(16).padStart(2, '0');
	const alpha = byte(lab.alpha);
	return `#${rgb.map(hex2).join('')}${alpha === 255 ? '' : alpha.toString(16).padStart(2, '0')}`;
}

const distance = (p: Lab, q: Lab) => Math.sqrt((p.l - q.l) ** 2 + (p.a - q.a) ** 2 + (p.b - q.b) ** 2);

/** The colour `color` becomes when `from` maps to `to` under `preserve`. */
function recolorOne(color: Lab, from: Lab, to: Lab, preserve: VectorRecolorPreserve, toHasAlpha: boolean): Lab {
	const alpha = toHasAlpha ? to.alpha : color.alpha;
	switch (preserve) {
		case 'tint':
			return { l: color.l + to.l - from.l, a: color.a + to.a - from.a, b: color.b + to.b - from.b, alpha };
		case 'lightness':
			return { l: color.l, a: to.a, b: to.b, alpha };
		case 'hue': {
			const chroma = Math.sqrt(color.a * color.a + color.b * color.b);
			const toChroma = Math.sqrt(to.a * to.a + to.b * to.b);
			if (toChroma < 1e-6) return { l: color.l, a: 0, b: 0, alpha };
			return { l: color.l, a: (to.a / toChroma) * chroma, b: (to.b / toChroma) * chroma, alpha };
		}
		default:
			return { ...to, alpha };
	}
}

/** A checked recolour mapping: each entry's keys and OKLab values. */
export interface VectorRecolorPlan {
	entries: Array<{ from: string; to: string; fromLab: Lab | null; toLab: Lab; toHasAlpha: boolean }>;
	preserve: VectorRecolorPreserve;
	tolerance: number;
}

/**
 * Checks a mapping: `to` must be a hex or rgb() colour, `from` any colour
 * (named colours match only themselves), each `from` once. Returns the plan or
 * an error sentence.
 */
export function planVectorRecolor(map: readonly VectorRecolorEntry[], options: VectorRecolorOptions = {}): VectorRecolorPlan | string {
	const preserve = options.preserve ?? 'exact';
	if (!VECTOR_RECOLOR_PRESERVE_MODES.includes(preserve)) return `preserve must be one of ${VECTOR_RECOLOR_PRESERVE_MODES.join(', ')}; got "${String(preserve)}".`;
	const tolerance = options.tolerance ?? 0;
	if (!(tolerance >= 0 && tolerance <= 1)) return `tolerance must be between 0 and 1 (an OKLab distance; 0.1 catches near shades); got ${String(options.tolerance)}.`;
	if (!map.length) return 'Pass at least one { from, to } pair; vector.listColors lists the colours in use.';
	const seen = new Set<string>();
	const entries: VectorRecolorPlan['entries'] = [];
	for (const [i, entry] of map.entries()) {
		const from = vectorColorKey(entry.from);
		if (from === null) return `map[${i}].from "${String(entry.from)}" is not a colour.`;
		const to = normalizeTokenColor(entry.to);
		const toLab = to ? labOf(to) : null;
		if (!to || !toLab) return `map[${i}].to "${String(entry.to)}" is not a colour; use hex such as "#1f4e79" or rgb().`;
		if (seen.has(from)) return `map has "${from}" twice; give each colour one target.`;
		seen.add(from);
		const fromLab = labOf(from);
		if (preserve !== 'exact' && !fromLab) return `map[${i}].from "${String(entry.from)}" must be a hex or rgb() colour for preserve "${preserve}".`;
		entries.push({ from, to, fromLab, toLab, toHasAlpha: to.length === 9 });
	}
	return { entries, preserve, tolerance };
}

/** The new colour for `color` under `plan`, or null when no entry matches it. */
export function recolorVectorColor(color: string, plan: VectorRecolorPlan): string | null {
	const key = vectorColorKey(color);
	if (key === null) return null;
	let best: VectorRecolorPlan['entries'][number] | null = null;
	const lab = labOf(key);
	// An opaque `from` also matches its translucent versions (`#ff000080` under `#ff0000`), keeping their alpha.
	const exact = plan.entries.find((e) => e.from === key) ?? (key.length === 9 ? plan.entries.find((e) => e.from === key.slice(0, 7)) : undefined);
	if (exact) best = exact;
	else if (plan.tolerance > 0 && lab) {
		let bestDistance = Infinity;
		for (const e of plan.entries) {
			if (!e.fromLab) continue;
			const d = distance(lab, e.fromLab);
			if (d <= plan.tolerance && d < bestDistance) {
				best = e;
				bestDistance = d;
			}
		}
	}
	if (!best) return null;
	if (!lab || !best.fromLab) return best.to;
	return hexOf(recolorOne(lab, best.fromLab, best.toLab, plan.preserve, best.toHasAlpha));
}

/**
 * Groups `colors` (an inventory) into at most `count` clusters by merging the
 * two closest clusters (OKLab distance between their most-used colours) until
 * `count` are left. Returns `from → to` pairs mapping each colour to its
 * cluster's most-used colour; colours that are not hex or rgb() are left out.
 */
export function reduceVectorColors(colors: readonly VectorColorUse[], count: number): VectorRecolorEntry[] {
	type Cluster = { rep: VectorColorUse; lab: Lab; members: VectorColorUse[] };
	const clusters: Cluster[] = [];
	for (const c of colors) {
		const lab = labOf(c.hex);
		if (lab) clusters.push({ rep: c, lab, members: [c] });
	}
	while (clusters.length > count) {
		let bi = 0;
		let bj = 1;
		let bd = Infinity;
		for (let i = 0; i < clusters.length; i++) {
			for (let j = i + 1; j < clusters.length; j++) {
				const d = distance(clusters[i].lab, clusters[j].lab);
				if (d < bd) {
					bd = d;
					bi = i;
					bj = j;
				}
			}
		}
		const a = clusters[bi];
		const b = clusters[bj];
		// `colors` is most-used first, so the earlier cluster's representative wins ties.
		const keep = b.rep.uses > a.rep.uses ? b : a;
		const merged: Cluster = { rep: keep.rep, lab: keep.lab, members: [...a.members, ...b.members] };
		clusters.splice(bj, 1);
		clusters[bi] = merged;
	}
	const out: VectorRecolorEntry[] = [];
	for (const cluster of clusters) {
		for (const m of cluster.members) if (m.hex !== cluster.rep.hex) out.push({ from: m.hex, to: cluster.rep.hex });
	}
	return out;
}
