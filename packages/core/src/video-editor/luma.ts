// Luma-map transitions (#654): a grey map, procedural or from an image, that the incoming clip is
// revealed through as a threshold sweeps it, with a soft edge and an optional coloured border band
// just ahead of the edge. One map, one set of ramps: the canvas, SVG and ffmpeg renders all use them.
import { pngDataUrl } from '../raster/png.js';

/**
 * Where a luma map's values come from:
 * - `noise`: seeded fractal value noise (organic dissolves, ink bleeds);
 * - `linear`: a ramp across the frame along `angle` (a soft wipe);
 * - `radial`: distance from `center` (a soft iris);
 * - `angle`: the angle around `center`, clockwise from `angle` (a clock wipe);
 * - `diamond`: the |dx| + |dy| distance from `center`;
 * - `image`: the luminance of an image asset (`asset`), stretched over the frame.
 * Dark parts of the map reveal the incoming clip first (light first with `invert`).
 */
export type VideoLumaMapKind = 'noise' | 'linear' | 'radial' | 'angle' | 'diamond' | 'image';
export const VIDEO_LUMA_MAP_KINDS = ['noise', 'linear', 'radial', 'angle', 'diamond', 'image'] as const;

/** A luma-map transition's map and edge (`VideoTransition.luma`). Every field but `map` has a default. */
export interface VideoLumaMap {
	map: VideoLumaMapKind;
	/** For image: the image asset whose luminance is the map. */
	asset?: string;
	/** For linear: the way the edge travels, degrees clockwise from rightwards (0 = left to right, 90 = top to bottom). For angle: where the sweep starts, degrees clockwise from 12 o'clock. Default 0. */
	angle?: number;
	/** For radial, angle and diamond: the centre as fractions of the frame [x, y] (default [0.5, 0.5]). */
	center?: [number, number];
	/** For noise: the pattern (a whole number; default 1). The same seed always gives the same pattern. */
	seed?: number;
	/** For noise: how many blobs across the frame's width at the coarsest level, 1–64 (default 6). */
	scale?: number;
	/** For noise: levels of detail, each half the size of the one before, 1–5 (default 3). */
	octaves?: number;
	/** Reveal the light parts of the map first instead of the dark (default false). */
	invert?: boolean;
	/** Width of the soft edge, as a share of the map's range 0–1 (0 = hard; default 0.1). */
	softness?: number;
	/** Width of the coloured band ahead of the edge, as a share of the map's range 0–1 (default 0: none). */
	borderWidth?: number;
	/** Softness of the band's outer edge, 0–1 (default 0.1). */
	borderSoftness?: number;
	/** The band's colour: hex `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` (default white). */
	borderColor?: string;
}

/** A luma map with every default filled in. */
export type VideoLumaMapResolved = Required<Omit<VideoLumaMap, 'asset'>> & { asset?: string };

export const VIDEO_LUMA_DEFAULTS = { angle: 0, center: [0.5, 0.5] as [number, number], seed: 1, scale: 6, octaves: 3, invert: false, softness: 0.1, borderWidth: 0, borderSoftness: 0.1, borderColor: '#ffffff' } as const;
export const VIDEO_LUMA_LIMITS = { scale: { min: 1, max: 64 }, octaves: { min: 1, max: 5 }, seed: { min: 0, max: 999999 } } as const;

/** Named looks for a luma-map transition. */
export type VideoLumaPreset = 'noise-dissolve' | 'soft-wipe' | 'ink-bleed' | 'radial-border-wipe';
export const VIDEO_LUMA_PRESET_NAMES = ['noise-dissolve', 'soft-wipe', 'ink-bleed', 'radial-border-wipe'] as const;
export const VIDEO_LUMA_PRESETS: Readonly<Record<VideoLumaPreset, { label: string; description: string; luma: VideoLumaMap }>> = {
	'noise-dissolve': { label: 'Noise dissolve', description: 'An organic, blotchy dissolve through fine noise with a soft edge.', luma: { map: 'noise', scale: 8, octaves: 3, seed: 1, softness: 0.15 } },
	'soft-wipe': { label: 'Soft wipe', description: 'A left-to-right wipe with a wide feathered edge.', luma: { map: 'linear', angle: 0, softness: 0.3 } },
	'ink-bleed': { label: 'Ink bleed', description: 'Coarse, ragged noise that spreads like ink, with a thin dark border along the edge.', luma: { map: 'noise', scale: 3, octaves: 5, seed: 7, softness: 0.04, borderWidth: 0.04, borderSoftness: 0.5, borderColor: '#111111' } },
	'radial-border-wipe': { label: 'Radial border wipe', description: 'A circle opening from the centre with a crisp white ring on its edge.', luma: { map: 'radial', softness: 0.02, borderWidth: 0.03, borderSoftness: 0.2, borderColor: '#ffffff' } }
};

/** The fields each map kind takes besides the edge and border (`invert`, `softness`, `borderWidth`, `borderSoftness`, `borderColor`). */
export const VIDEO_LUMA_MAP_FIELDS: Readonly<Record<VideoLumaMapKind, readonly ('asset' | 'angle' | 'center' | 'seed' | 'scale' | 'octaves')[]>> = {
	noise: ['seed', 'scale', 'octaves'],
	linear: ['angle'],
	radial: ['center'],
	angle: ['center', 'angle'],
	diamond: ['center'],
	image: ['asset']
};

/** Names for the map kinds, for menus. */
export const VIDEO_LUMA_MAP_LABELS: Readonly<Record<VideoLumaMapKind, string>> = { noise: 'Noise', linear: 'Linear', radial: 'Radial', angle: 'Clock (angle)', diamond: 'Diamond', image: 'Image' };

/** The preset's luma map, with `patch` laid over it. */
export const videoLumaPreset = (name: VideoLumaPreset, patch: Partial<VideoLumaMap> = {}): VideoLumaMap => ({ ...VIDEO_LUMA_PRESETS[name].luma, ...patch });

/** The preset a map matches exactly (every field the preset sets, and no others that change the look), or null. */
export function videoLumaPresetOf(luma: VideoLumaMap | undefined): VideoLumaPreset | null {
	if (!luma) return null;
	const r = resolveVideoLuma(luma);
	for (const name of VIDEO_LUMA_PRESET_NAMES) {
		const p = resolveVideoLuma(VIDEO_LUMA_PRESETS[name].luma);
		if (JSON.stringify(p) === JSON.stringify(r)) return name;
	}
	return null;
}

/** A map with its defaults filled in. */
export function resolveVideoLuma(luma: VideoLumaMap | undefined): VideoLumaMapResolved {
	const l = luma ?? VIDEO_LUMA_PRESETS['noise-dissolve'].luma;
	const d = VIDEO_LUMA_DEFAULTS;
	return {
		map: l.map,
		...(l.asset !== undefined ? { asset: l.asset } : {}),
		angle: l.angle ?? d.angle,
		center: l.center ?? [d.center[0], d.center[1]],
		seed: l.seed ?? d.seed,
		scale: l.scale ?? d.scale,
		octaves: l.octaves ?? d.octaves,
		invert: l.invert ?? d.invert,
		softness: l.softness ?? d.softness,
		borderWidth: l.borderWidth ?? d.borderWidth,
		borderSoftness: l.borderSoftness ?? d.borderSoftness,
		borderColor: l.borderColor ?? d.borderColor
	};
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

const LUMA_KEYS = ['map', 'asset', 'angle', 'center', 'seed', 'scale', 'octaves', 'invert', 'softness', 'borderWidth', 'borderSoftness', 'borderColor'] as const;
const fail = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` as `{ r, g, b, a }` (0–255, alpha 0–1), or null. */
export function parseVideoHexColor(c: string): { r: number; g: number; b: number; a: number } | null {
	const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c.trim());
	if (!m) return null;
	const h = m[1].length <= 4 ? [...m[1]].map((x) => x + x).join('') : m[1];
	return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
}

/**
 * A luma map `{ map, asset, angle, center, seed, scale, octaves, invert, softness, borderWidth,
 * borderSoftness, borderColor }`, checked field by field with errors that name the path. Fields
 * that do not apply to the map kind are refused, so a typo or a wrong guess is never ignored.
 */
export function parseVideoLumaMap(v: unknown, path: string): VideoLumaMap {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) return fail(path, 'must be an object { map, ... }');
	const o = v as Record<string, unknown>;
	const unknown = Object.keys(o).find((k) => !(LUMA_KEYS as readonly string[]).includes(k));
	if (unknown) fail(`${path}.${unknown}`, `is not a luma map field (it takes ${LUMA_KEYS.join(', ')})`);
	if (!(VIDEO_LUMA_MAP_KINDS as readonly unknown[]).includes(o.map)) fail(`${path}.map`, `must be one of ${VIDEO_LUMA_MAP_KINDS.map((k) => `"${k}"`).join(', ')}`);
	const map = o.map as VideoLumaMapKind;
	const only = (key: string, kinds: readonly VideoLumaMapKind[]) => {
		if (o[key] !== undefined && !kinds.includes(map)) fail(`${path}.${key}`, `is only for ${kinds.map((k) => `"${k}"`).join(' and ')} maps (this one is "${map}")`);
	};
	const num = (key: string, min: number, max: number, integer = false): number | undefined => {
		const x = o[key];
		if (x === undefined) return undefined;
		if (typeof x !== 'number' || !Number.isFinite(x)) return fail(`${path}.${key}`, 'must be a number');
		if (integer && !Number.isInteger(x)) fail(`${path}.${key}`, 'must be a whole number');
		if (x < min || x > max) fail(`${path}.${key}`, `must be between ${min} and ${max}`);
		return x;
	};
	only('asset', ['image']);
	only('angle', ['linear', 'angle']);
	only('center', ['radial', 'angle', 'diamond']);
	only('seed', ['noise']);
	only('scale', ['noise']);
	only('octaves', ['noise']);
	if (map === 'image' && (typeof o.asset !== 'string' || !o.asset)) fail(`${path}.asset`, 'is required for an image map: the id of an image asset');
	let center: [number, number] | undefined;
	if (o.center !== undefined) {
		const c = o.center;
		if (!Array.isArray(c) || c.length !== 2 || !c.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1)) fail(`${path}.center`, 'must be [x, y], each a fraction of the frame from 0 to 1');
		center = [(c as number[])[0], (c as number[])[1]];
	}
	if (o.invert !== undefined && typeof o.invert !== 'boolean') fail(`${path}.invert`, 'must be true or false');
	let borderColor: string | undefined;
	if (o.borderColor !== undefined) {
		if (typeof o.borderColor !== 'string' || !parseVideoHexColor(o.borderColor)) fail(`${path}.borderColor`, 'must be a hex colour: "#rgb", "#rgba", "#rrggbb" or "#rrggbbaa"');
		borderColor = (o.borderColor as string).trim().toLowerCase();
	}
	const out: VideoLumaMap = { map };
	const set = <K extends keyof VideoLumaMap>(k: K, x: VideoLumaMap[K] | undefined) => {
		if (x !== undefined) out[k] = x;
	};
	set('asset', o.asset as string | undefined);
	set('angle', num('angle', -360, 360));
	set('center', center);
	set('seed', num('seed', VIDEO_LUMA_LIMITS.seed.min, VIDEO_LUMA_LIMITS.seed.max, true));
	set('scale', num('scale', VIDEO_LUMA_LIMITS.scale.min, VIDEO_LUMA_LIMITS.scale.max));
	set('octaves', num('octaves', VIDEO_LUMA_LIMITS.octaves.min, VIDEO_LUMA_LIMITS.octaves.max, true));
	set('invert', o.invert as boolean | undefined);
	set('softness', num('softness', 0, 1));
	set('borderWidth', num('borderWidth', 0, 1));
	set('borderSoftness', num('borderSoftness', 0, 1));
	set('borderColor', borderColor);
	return out;
}

// ---------------------------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------------------------

const P = 65521;
/** `a mod b` as ffmpeg's `mod()` computes it (a − floor(a / b) × b), so both give the same integers. */
const fmod = (a: number, b: number) => a - Math.floor(a / b) * b;
/** An integer hash of a lattice point, 0–1. Every step stays an exact integer in a double, so ffmpeg's expressions give the same value. */
function latticeHash(ix: number, iy: number, s: number): number {
	const h0 = fmod(ix * 1619 + iy * 31337 + (s * 1013 + 7), P);
	const h1 = fmod(h0 * h0 + 12345, P);
	const h2 = fmod(h1 * h0 + 54321, P);
	return fmod(h2 * h2 + h1, P) / (P - 1);
}
/** Spread of the octave sum around 0.5 for 1–5 octaves (measured); the logistic curve below flattens the histogram with it. */
const NOISE_SIGMA = [0.204, 0.149, 0.131, 0.123, 0.119];
const noiseCell = (width: number, scale: number, k: number) => width / scale / 2 ** k;
const noiseK = (octaves: number) => 1.702 / NOISE_SIGMA[octaves - 1];

/**
 * Seeded fractal value noise at frame pixel (x, y), 0–1: `octaves` levels of smoothly
 * interpolated lattice values, the coarsest `scale` cells across `width`, flattened through a
 * logistic curve so the dissolve uncovers about the same area at every moment.
 */
export function videoLumaNoise(x: number, y: number, width: number, scale: number, octaves: number, seed: number): number {
	let sum = 0;
	let total = 0;
	let amp = 1;
	for (let k = 0; k < octaves; k++) {
		const c = noiseCell(width, scale, k);
		const gx = x / c;
		const gy = y / c;
		const ix = Math.floor(gx);
		const iy = Math.floor(gy);
		let fx = gx - ix;
		fx = fx * fx * (3 - 2 * fx);
		let fy = gy - iy;
		fy = fy * fy * (3 - 2 * fy);
		const s = seed + 101 * k;
		const a = latticeHash(ix, iy, s);
		const b = latticeHash(ix + 1, iy, s);
		const top = a + (b - a) * fx;
		const c0 = latticeHash(ix, iy + 1, s);
		const bottom = c0 + (latticeHash(ix + 1, iy + 1, s) - c0) * fx;
		sum = sum + amp * (top + (bottom - top) * fy);
		total += amp;
		amp *= 0.5;
	}
	const n = sum / total;
	return 1 / (1 + Math.exp(-noiseK(octaves) * (n - 0.5)));
}

const cornerMax = (W: number, H: number, cx: number, cy: number, f: (dx: number, dy: number) => number) =>
	Math.max(
		f(cx, cy),
		f(W - cx, cy),
		f(cx, H - cy),
		f(W - cx, H - cy)
	) || 1;

/**
 * A procedural map's value (0–1, before `invert`) at frame pixel (x, y) of a `width` × `height`
 * frame. Image maps have no procedural value (null): read the image (`videoLumaImageValues`).
 */
export function videoLumaMapValue(luma: VideoLumaMap, x: number, y: number, width: number, height: number): number | null {
	const l = resolveVideoLuma(luma);
	const cx = l.center[0] * width;
	const cy = l.center[1] * height;
	switch (l.map) {
		case 'noise':
			return videoLumaNoise(x, y, width, l.scale, l.octaves, l.seed);
		case 'linear': {
			const a = (l.angle * Math.PI) / 180;
			const dx = Math.cos(a);
			const dy = Math.sin(a);
			const ext = Math.abs(dx) * width + Math.abs(dy) * height;
			return ((x - width / 2) * dx + (y - height / 2) * dy) / ext + 0.5;
		}
		case 'radial':
			return Math.hypot(x - cx, y - cy) / cornerMax(width, height, cx, cy, Math.hypot);
		case 'diamond':
			return (Math.abs(x - cx) + Math.abs(y - cy)) / cornerMax(width, height, cx, cy, (a, b) => a + b);
		case 'angle': {
			const deg = (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
			return fmod(deg - l.angle, 360) / 360;
		}
		default:
			return null;
	}
}

/** Most map samples along the frame's longer side: the map and the masks are worked out on this grid and stretched over the frame. */
export const VIDEO_LUMA_GRID = 256;

/** The grid a luma map is sampled on for a `width` × `height` frame (at most `VIDEO_LUMA_GRID` along the longer side). */
export function videoLumaGridSize(width: number, height: number): { width: number; height: number } {
	const k = Math.min(1, VIDEO_LUMA_GRID / Math.max(width, height, 1));
	return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

const gridCache = new Map<string, Uint8Array>();
const urlCache = new Map<string, string>();
const remember = <T>(cache: Map<string, T>, key: string, make: () => T): T => {
	const hit = cache.get(key);
	if (hit !== undefined) return hit;
	const v = make();
	if (cache.size >= 24) cache.delete(cache.keys().next().value!);
	cache.set(key, v);
	return v;
};
const mapKey = (l: VideoLumaMapResolved, width: number, height: number) => JSON.stringify([l.map, l.angle, l.center, l.seed, l.scale, l.octaves, width, height]);

/**
 * A procedural map sampled at the centres of its grid cells (`videoLumaGridSize`), as bytes 0–255
 * (before `invert`), row by row. Cached per map and frame size, so a transition works it out once.
 * The renders all read these bytes: the canvas masks from them, the SVG embeds them as a PNG and
 * ffmpeg computes the same values in its expressions. Null for an image map.
 */
export function videoLumaMapGrid(luma: VideoLumaMap, width: number, height: number): Uint8Array | null {
	const l = resolveVideoLuma(luma);
	if (l.map === 'image') return null;
	const grid = videoLumaGridSize(width, height);
	return remember(gridCache, mapKey(l, width, height), () => {
		const out = new Uint8Array(grid.width * grid.height);
		const sx = width / grid.width;
		const sy = height / grid.height;
		for (let j = 0; j < grid.height; j++)
			for (let i = 0; i < grid.width; i++) out[j * grid.width + i] = Math.round(Math.min(1, Math.max(0, videoLumaMapValue(l, (i + 0.5) * sx, (j + 0.5) * sy, width, height)!)) * 255);
		return out;
	});
}

/** A procedural map as a grey PNG data URL of its grid (`videoLumaMapGrid`), cached; null for an image map. */
export function videoLumaMapDataUrl(luma: VideoLumaMap, width: number, height: number): string | null {
	const l = resolveVideoLuma(luma);
	if (l.map === 'image') return null;
	const grid = videoLumaGridSize(width, height);
	return remember(urlCache, mapKey(l, width, height), () => pngDataUrl(grid.width, grid.height, videoLumaMapGrid(l, width, height)!, 1));
}

/** Luminance (Rec. 709, as SVG's `saturate` matrix at 0 computes it) of RGBA pixels as grey bytes. */
export function videoLumaImageValues(rgba: ArrayLike<number>, count: number): Uint8Array {
	const out = new Uint8Array(count);
	for (let i = 0; i < count; i++) out[i] = Math.round(Math.min(255, 0.2126 * rgba[4 * i] + 0.7152 * rgba[4 * i + 1] + 0.0722 * rgba[4 * i + 2]));
	return out;
}

// ---------------------------------------------------------------------------------------------
// The sweep
// ---------------------------------------------------------------------------------------------

/** Narrowest edge (as a share of the map's range), so a hard edge is still a ramp the renderers draw the same. */
export const VIDEO_LUMA_MIN_SOFTNESS = 0.002;

/** `clamp(slope × value + intercept, 0, 1)` for a map value 0–1. */
export interface VideoLumaRamp {
	slope: number;
	intercept: number;
}

/**
 * The ramps of a luma map at `progress` (0–1), in terms of the map's raw value v (0–1, `invert`
 * folded in): `reveal` is how much of the incoming clip shows; the border band is
 * `outer × hole`, where `hole` is 1 − reveal. Everything is a clamped straight line in v, which
 * is what SVG's `feComponentTransfer` (type linear) and ffmpeg's `clip()` compute.
 *
 * With softness s, border width w and border softness b: a threshold T sweeps from
 * −(s / 2 + w + b / 2) (−s / 2 without a border) to 1 + s / 2, so nothing shows at 0 and
 * everything at 1; reveal = (T − m) / s + 0.5 and outer = (T − m + w + s / 2) / b + 0.5 for
 * m = v (1 − v inverted), so the band's full width w sits just ahead of the soft edge.
 */
export function videoLumaRamps(progress: number, luma: VideoLumaMap): { reveal: VideoLumaRamp; outer: VideoLumaRamp | null; hole: VideoLumaRamp } {
	const l = resolveVideoLuma(luma);
	const p = Math.min(1, Math.max(0, progress));
	const s = Math.max(VIDEO_LUMA_MIN_SOFTNESS, l.softness);
	const w = l.borderWidth;
	const b = Math.max(VIDEO_LUMA_MIN_SOFTNESS, l.borderSoftness);
	const t0 = -(s / 2 + (w > 0 ? w + b / 2 : 0));
	const t1 = 1 + s / 2;
	const T = t0 + (t1 - t0) * p;
	// m = v, or 1 − v inverted: (T − m) / s + 0.5 as slope × v + intercept.
	const line = (offset: number, width: number): VideoLumaRamp =>
		l.invert ? { slope: 1 / width, intercept: (T + offset - 1) / width + 0.5 } : { slope: -1 / width, intercept: (T + offset) / width + 0.5 };
	const reveal = line(0, s);
	return { reveal, outer: w > 0 ? line(w + s / 2, b) : null, hole: { slope: -reveal.slope, intercept: 1 - reveal.intercept } };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** A ramp at a map value 0–1. */
export const videoLumaRampAt = (r: VideoLumaRamp, v: number): number => clamp01(r.slope * v + r.intercept);

/**
 * The pure maths of a luma-map transition at one map value v (0–1, before `invert`) and `progress`
 * (0–1): how much of the incoming clip shows (`reveal`) and how much of the border colour sits under
 * it (`border`, before the colour's own alpha). The renderers lay the border over what is beneath
 * and the incoming clip, at `reveal`, over that.
 */
export function videoLumaMix(v: number, progress: number, luma: VideoLumaMap): { reveal: number; border: number } {
	const r = videoLumaRamps(progress, luma);
	return { reveal: videoLumaRampAt(r.reveal, v), border: r.outer ? videoLumaRampAt(r.outer, v) * videoLumaRampAt(r.hole, v) : 0 };
}

/**
 * One part of a luma-map transition as mask bytes (0–255) on the map's grid: the incoming clip's
 * `reveal`, or the `border` band. `values` are the map's grid bytes (`videoLumaMapGrid`, or an
 * image's `videoLumaImageValues`).
 */
export function videoLumaMask(values: ArrayLike<number>, progress: number, luma: VideoLumaMap, part: 'reveal' | 'border'): Uint8ClampedArray {
	const r = videoLumaRamps(progress, luma);
	const out = new Uint8ClampedArray(values.length);
	for (let i = 0; i < values.length; i++) {
		const v = values[i] / 255;
		out[i] = Math.round(255 * (part === 'reveal' ? videoLumaRampAt(r.reveal, v) : r.outer ? videoLumaRampAt(r.outer, v) * videoLumaRampAt(r.hole, v) : 0));
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------------------------

/** A number for an ffmpeg expression, exactly (its shortest round-trip form). */
const num = (v: number) => (Object.is(v, -0) ? '0' : String(v));

/** The lattice hash in an ffmpeg expression (variables 0–2), with the same integer steps as `latticeHash`. */
const hashExpr = (ix: string, iy: string, s: number) => `(st(0,mod(${ix}*1619+${iy}*31337+${num(s * 1013 + 7)},${P}));st(1,mod(ld(0)*ld(0)+12345,${P}));st(2,mod(ld(1)*ld(0)+54321,${P}));mod(ld(2)*ld(2)+ld(1),${P})/${P - 1})`;

/**
 * A procedural map's value (0–1, before `invert`) at the frame pixel (`x`, `y`) given as ffmpeg
 * expressions: the same steps as `videoLumaMapValue`, so `geq` computes the bytes of
 * `videoLumaMapGrid`. Uses variables 0–9 of `st()` / `ld()`. Null for an image map.
 */
export function videoLumaFfmpegMapExpr(luma: VideoLumaMap, x: string, y: string, width: number, height: number): string | null {
	const l = resolveVideoLuma(luma);
	const cx = l.center[0] * width;
	const cy = l.center[1] * height;
	switch (l.map) {
		case 'noise': {
			const steps = ['st(3,0)'];
			let amp = 1;
			let total = 0;
			for (let k = 0; k < l.octaves; k++) {
				const c = num(noiseCell(width, l.scale, k));
				const s = l.seed + 101 * k;
				steps.push(
					`st(6,floor(${x}/${c}))`,
					`st(7,floor(${y}/${c}))`,
					`st(4,${x}/${c}-ld(6))`,
					'st(4,ld(4)*ld(4)*(3-2*ld(4)))',
					`st(5,${y}/${c}-ld(7))`,
					'st(5,ld(5)*ld(5)*(3-2*ld(5)))',
					`st(8,${hashExpr('ld(6)', 'ld(7)', s)})`,
					`st(9,${hashExpr('(ld(6)+1)', 'ld(7)', s)})`,
					'st(8,ld(8)+(ld(9)-ld(8))*ld(4))',
					`st(9,${hashExpr('ld(6)', '(ld(7)+1)', s)})`,
					`st(9,ld(9)+(${hashExpr('(ld(6)+1)', '(ld(7)+1)', s)}-ld(9))*ld(4))`,
					`st(3,ld(3)+${num(amp)}*(ld(8)+(ld(9)-ld(8))*ld(5)))`
				);
				total += amp;
				amp *= 0.5;
			}
			return `(${steps.join(';')};1/(1+exp(${num(-noiseK(l.octaves))}*(ld(3)/${num(total)}-0.5))))`;
		}
		case 'linear': {
			const a = (l.angle * Math.PI) / 180;
			const dx = Math.cos(a);
			const dy = Math.sin(a);
			const ext = Math.abs(dx) * width + Math.abs(dy) * height;
			return `((((${x})-${num(width / 2)})*${num(dx)}+((${y})-${num(height / 2)})*${num(dy)})/${num(ext)}+0.5)`;
		}
		case 'radial':
			return `(hypot((${x})-${num(cx)},(${y})-${num(cy)})/${num(cornerMax(width, height, cx, cy, Math.hypot))})`;
		case 'diamond':
			return `((abs((${x})-${num(cx)})+abs((${y})-${num(cy)}))/${num(cornerMax(width, height, cx, cy, (a, b) => a + b))})`;
		case 'angle':
			return `(mod(atan2((${x})-${num(cx)},${num(cy)}-(${y}))*${num(180 / Math.PI)}-${num(l.angle)},360)/360)`;
		default:
			return null;
	}
}

/**
 * A `geq` luminance expression for one part of a luma-map transition on the map's grid (a
 * `gw` × `gh` grey stream whose time `T` is the timeline's, in seconds): 0 before `from` (s), 255
 * after `to`, the part's mask in between. `value` is the map value expression at pixel (X, Y)
 * (for an image map, `lum(X,Y)/255`); `scale` multiplies the mask (a border colour's alpha).
 */
export function videoLumaFfmpegMaskExpr(luma: VideoLumaMap, part: 'reveal' | 'border', value: string, from: number, to: number, scale = 1): string {
	const l = resolveVideoLuma(luma);
	const p = `clip((T-${num(from)})/${num(to - from)},0,1)`;
	// The ramps are straight lines in progress too: work them out at 0 and 1 and interpolate.
	const r0 = videoLumaRamps(0, l);
	const r1 = videoLumaRamps(1, l);
	const line = (a: VideoLumaRamp, b: VideoLumaRamp) => `clip(${num(a.slope)}*ld(1)+(${num(a.intercept)}+(${num(b.intercept - a.intercept)})*ld(0)),0,1)`;
	const mask = part === 'reveal' ? line(r0.reveal, r1.reveal) : r0.outer && r1.outer ? `${line(r0.outer, r1.outer)}*${line(r0.hole, r1.hole)}` : '0';
	// Variables 0 and 1 hold progress and the quantised map value (the noise expression uses 0–9 first).
	const body = `st(1,round(${value}*255)/255);st(0,${p});${num(255 * scale)}*${mask}+0.5`;
	return `if(lt(T,${num(from)}),0,if(gte(T,${num(to)}),${part === 'reveal' ? 255 : 0},${body}))`;
}

/**
 * A layer's part in a luma-map transition (`VideoLayer.luma`): the incoming clip's picture shown
 * where the map has been reached (`reveal`), or the border colour's full-frame layer beneath it
 * (`border`). The mask is in frame pixels, outside the layer's own transform, like an iris.
 */
export interface VideoLayerLuma {
	part: 'reveal' | 'border';
	/** 0–1 through the transition. */
	progress: number;
	luma: VideoLumaMapResolved;
	/** For an image map: the image's `src` (absent when the asset is missing: drawn as a crossfade). */
	src?: string;
}

/** What a renderer draws when it cannot mask a layer: the incoming clip crossfades, the border is left out. */
export const videoLumaFallbackOpacity = (l: VideoLayerLuma): number => (l.part === 'reveal' ? l.progress : 0);
