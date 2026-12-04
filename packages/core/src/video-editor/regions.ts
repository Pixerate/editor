import type { VideoEdit } from './edit.js';
import { videoMaskPolygon } from './mask.js';
import { videoClipTimeOfSource } from './events.js';
import { videoClipSourceTime } from './remap.js';
import { findVideoClip } from './timeline.js';
import { VIDEO_REGION_MASK_KINDS, VIDEO_REGION_MASK_STYLES, type VideoAsset, type VideoMediaClip, type VideoProject, type VideoRegionBounds, type VideoRegionKey, type VideoRegionMask, type VideoRegionMaskKind, type VideoRegionMaskStyle } from './types.js';

/**
 * Region masks (#561): a `sensitive` region blurs or pixelates what is inside it (an email address,
 * an API key), a `highlight` region dims everything outside it. They live on a media clip in its
 * source's time and pixels, like input events, so a region stays on what it covers through trims,
 * speed changes, ramps and zooms. Each renderer draws the same outline (`videoMaskPolygon`, a
 * rectangle placed through the layer's rect), so the canvas preview, SVG frames and the ffmpeg
 * export agree.
 */

export const VIDEO_REGION_DEFAULTS = { style: 'blur' as VideoRegionMaskStyle, blur: 24, pixelSize: 16, dim: 0.6 } as const;
export const VIDEO_REGION_LIMITS = { blur: { min: 1, max: 200 }, pixelSize: { min: 2, max: 400 }, dim: { min: 0, max: 1 } } as const;
export const VIDEO_REGION_KIND_LABELS: Record<VideoRegionMaskKind, string> = { sensitive: 'Sensitive (hide inside)', highlight: 'Highlight (dim outside)' };
export const VIDEO_REGION_STYLE_LABELS: Record<VideoRegionMaskStyle, string> = { blur: 'Blur', pixelate: 'Pixelate' };
/** At most this many keys on one region. */
export const VIDEO_REGION_MAX_KEYS = 500;

const REGION_FIELDS = ['id', 'kind', 'name', 'from', 'to', 'bounds', 'keys', 'style', 'blur', 'pixelSize', 'dim'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const finite = (v: unknown, path: string, { min, max, positive }: { min?: number; max?: number; positive?: boolean } = {}): number => {
	if (typeof v !== 'number' || !Number.isFinite(v)) return fail(path, 'must be a number');
	if (positive && !(v > 0)) fail(path, 'must be greater than 0');
	if (min !== undefined && max !== undefined && (v < min || v > max)) fail(path, `must be between ${min} and ${max}`);
	if (min !== undefined && v < min) fail(path, `must be at least ${min}`);
	return v;
};

/** Bounds `{ x, y, width, height }` in source px, checked (`width` and `height` above 0). */
export function parseVideoRegionBounds(v: unknown, path: string): VideoRegionBounds {
	if (!isObject(v)) return fail(path, 'must be an object { x, y, width, height } in source pixels');
	const extra = Object.keys(v).find((k) => !['x', 'y', 'width', 'height'].includes(k));
	if (extra) fail(`${path}.${extra}`, 'is not a bounds field; use x, y, width, height');
	return { x: finite(v.x, `${path}.x`), y: finite(v.y, `${path}.y`), width: finite(v.width, `${path}.width`, { positive: true }), height: finite(v.height, `${path}.height`, { positive: true }) };
}

/** One region mask from JSON, checked field by field (`path` names the first bad one). */
export function parseVideoRegionMask(v: unknown, path = 'region'): VideoRegionMask {
	if (!isObject(v)) return fail(path, 'must be an object { id, kind, from, to, bounds }');
	const extra = Object.keys(v).find((k) => !REGION_FIELDS.includes(k));
	if (extra) fail(`${path}.${extra}`, `is not a region mask field; use ${REGION_FIELDS.join(', ')}`);
	if (typeof v.id !== 'string' || !v.id) fail(`${path}.id`, 'must be a non-empty string');
	if (!VIDEO_REGION_MASK_KINDS.includes(v.kind as VideoRegionMaskKind)) fail(`${path}.kind`, `must be one of ${VIDEO_REGION_MASK_KINDS.map((k) => `"${k}"`).join(', ')}`);
	const kind = v.kind as VideoRegionMaskKind;
	const from = finite(v.from, `${path}.from`, { min: 0 });
	const to = finite(v.to, `${path}.to`);
	if (!(to > from)) fail(`${path}.to`, `must be after from (${from})`);
	const out: VideoRegionMask = { id: v.id as string, kind, from, to, bounds: parseVideoRegionBounds(v.bounds, `${path}.bounds`) };
	if (v.name !== undefined) {
		if (typeof v.name !== 'string') fail(`${path}.name`, 'must be a string');
		out.name = v.name as string;
	}
	if (v.keys !== undefined) {
		if (!Array.isArray(v.keys) || v.keys.length < 2) fail(`${path}.keys`, 'must be a list of at least 2 { t, x, y, width, height } (source ms and px); use bounds for a region that stays put');
		if ((v.keys as unknown[]).length > VIDEO_REGION_MAX_KEYS) fail(`${path}.keys`, `holds more than ${VIDEO_REGION_MAX_KEYS} keys`);
		const keys = (v.keys as unknown[]).map((k, i): VideoRegionKey => {
			if (!isObject(k)) return fail(`${path}.keys[${i}]`, 'must be an object { t, x, y, width, height }');
			const { t, ...rest } = k;
			return { t: finite(t, `${path}.keys[${i}].t`, { min: 0 }), ...parseVideoRegionBounds(rest, `${path}.keys[${i}]`) };
		});
		keys.sort((a, b) => a.t - b.t);
		for (let i = 1; i < keys.length; i++) if (keys[i].t === keys[i - 1].t) fail(`${path}.keys`, `has two keys at ${keys[i].t} ms; give each moment one key`);
		out.keys = keys;
	}
	const only = (field: string, k: VideoRegionMaskKind) => v[field] !== undefined && kind !== k && fail(`${path}.${field}`, `is only for ${k} regions`);
	only('style', 'sensitive');
	only('blur', 'sensitive');
	only('pixelSize', 'sensitive');
	only('dim', 'highlight');
	if (v.style !== undefined) {
		if (!VIDEO_REGION_MASK_STYLES.includes(v.style as VideoRegionMaskStyle)) fail(`${path}.style`, `must be one of ${VIDEO_REGION_MASK_STYLES.map((s) => `"${s}"`).join(', ')}`);
		out.style = v.style as VideoRegionMaskStyle;
	}
	const L = VIDEO_REGION_LIMITS;
	if (v.blur !== undefined) out.blur = finite(v.blur, `${path}.blur`, L.blur);
	if (v.pixelSize !== undefined) out.pixelSize = finite(v.pixelSize, `${path}.pixelSize`, L.pixelSize);
	if (v.dim !== undefined) out.dim = finite(v.dim, `${path}.dim`, L.dim);
	return out;
}

/** A clip's region masks from JSON (`undefined` when absent or empty); ids must be unique within the clip. */
export function parseVideoRegionMasks(v: unknown, path = 'regions'): VideoRegionMask[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be a list of region masks { id, kind, from, to, bounds }');
	const seen = new Set<string>();
	const out = v.map((r, i) => {
		const region = parseVideoRegionMask(r, `${path}[${i}]`);
		if (seen.has(region.id)) fail(`${path}[${i}].id`, `repeats "${region.id}"; each region on a clip needs its own id`);
		seen.add(region.id);
		return region;
	});
	return out.length ? out : undefined;
}

/** A region with its defaults filled in. */
export function resolveVideoRegionMask(region: VideoRegionMask): VideoRegionMask & { style: VideoRegionMaskStyle; blur: number; pixelSize: number; dim: number } {
	const d = VIDEO_REGION_DEFAULTS;
	return { ...region, style: region.style ?? d.style, blur: region.blur ?? d.blur, pixelSize: region.pixelSize ?? d.pixelSize, dim: region.dim ?? d.dim };
}

/** Where a region is at source time `t` (ms): its bounds, or its keys interpolated in straight lines (held outside them). */
export function videoRegionBoundsAt(region: Pick<VideoRegionMask, 'bounds' | 'keys'>, t: number): VideoRegionBounds {
	const keys = region.keys;
	if (!keys?.length) return { ...region.bounds };
	const pick = ({ x, y, width, height }: VideoRegionBounds) => ({ x, y, width, height });
	if (t <= keys[0].t) return pick(keys[0]);
	const last = keys[keys.length - 1];
	if (t >= last.t) return pick(last);
	let i = 1;
	while (keys[i].t < t) i++;
	const a = keys[i - 1];
	const b = keys[i];
	const u = (t - a.t) / (b.t - a.t);
	const mix = (p: number, q: number) => p + (q - p) * u;
	return { x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), height: mix(a.height, b.height) };
}

/** The smallest rectangle holding a region wherever it goes (its bounds, or every key). */
export function videoRegionUnionBounds(region: Pick<VideoRegionMask, 'bounds' | 'keys'>): VideoRegionBounds {
	const all = region.keys?.length ? region.keys : [region.bounds];
	const x0 = Math.min(...all.map((b) => b.x));
	const y0 = Math.min(...all.map((b) => b.y));
	const x1 = Math.max(...all.map((b) => b.x + b.width));
	const y1 = Math.max(...all.map((b) => b.y + b.height));
	return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Whether a region shows at source time `t` (ms): from `from` up to, not including, `to`. */
export const videoRegionActive = (region: Pick<VideoRegionMask, 'from' | 'to'>, t: number): boolean => t >= region.from && t < region.to;

/** A region resolved for one layer at one moment, in frame pixels (before the layer's rotation). */
export interface VideoLayerRegion {
	id: string;
	kind: VideoRegionMaskKind;
	/** The outline, `[x, y]` frame pixels before the layer's rotation (a rectangle, clockwise from the top left). */
	points: [number, number][];
	/** The outline's box in frame pixels. */
	rect: { x: number; y: number; width: number; height: number };
	/** For sensitive: blur or pixelate, the blur radius and block size in frame pixels. */
	style?: VideoRegionMaskStyle;
	blur?: number;
	pixelSize?: number;
	/** For highlight: how dark the outside gets, 0–1. */
	dim?: number;
}

/** The size of a media clip's source picture (its asset's, else the project's). */
export const videoRegionSourceSize = (asset: VideoAsset | undefined, project: { width: number; height: number }) => ({ width: asset?.width ?? project.width, height: asset?.height ?? project.height });

/**
 * A clip's regions showing at `sourceTime` (ms), placed for a layer whose picture sits at `rect`
 * (frame px): outlines through `videoMaskPolygon`, strengths scaled from source to frame pixels.
 */
export function videoLayerRegions(regions: readonly VideoRegionMask[] | undefined, sourceTime: number, rect: { x: number; y: number; width: number; height: number }, size: { width: number; height: number }): VideoLayerRegion[] {
	if (!regions?.length || !(size.width > 0) || !(size.height > 0)) return [];
	const kx = rect.width / size.width;
	const ky = rect.height / size.height;
	const k = (Math.abs(kx) + Math.abs(ky)) / 2;
	const out: VideoLayerRegion[] = [];
	for (const raw of regions) {
		if (!videoRegionActive(raw, sourceTime)) continue;
		const r = resolveVideoRegionMask(raw);
		const b = videoRegionBoundsAt(r, sourceTime);
		const points = videoMaskPolygon({ shape: 'rectangle', x: (b.x + b.width / 2) / size.width, y: (b.y + b.height / 2) / size.height, width: b.width / size.width, height: b.height / size.height }, rect);
		const box = { x: rect.x + b.x * kx, y: rect.y + b.y * ky, width: b.width * kx, height: b.height * ky };
		if (r.kind === 'sensitive') out.push({ id: r.id, kind: r.kind, points, rect: box, style: r.style, blur: r.blur * k, pixelSize: Math.max(1, r.pixelSize * k) });
		else out.push({ id: r.id, kind: r.kind, points, rect: box, dim: r.dim });
	}
	return out;
}

/** The clip and its asset, checked: a media clip with a picture (a video or an image). */
export function videoRegionMaskTarget(project: VideoProject, clipId: string): { clip: VideoMediaClip; asset: VideoAsset } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}" on the project's tracks; get_video_project lists the clips.`);
	const clip = found.clip;
	if (clip.type !== 'media') throw new Error(`Clip "${clipId}" is a ${clip.type} clip; region masks go on a media clip (the recording whose pixels they cover).`);
	const asset = project.assets.find((a) => a.id === clip.asset);
	if (!asset) throw new Error(`Clip "${clipId}" plays asset "${clip.asset}", which is not in the project.`);
	if (asset.kind === 'audio') throw new Error(`Clip "${clipId}" plays an audio asset, which has no picture to mask.`);
	return { clip, asset };
}

/** Whether a clip can have region masks (a media clip with a picture), for showing a regions panel. */
export function videoClipCanHaveRegions(project: VideoProject, clipId: string | undefined): boolean {
	if (!clipId) return false;
	try {
		videoRegionMaskTarget(project, clipId);
		return true;
	} catch {
		return false;
	}
}

/** Source ms a clip shows at timeline `time` (clamped into the clip). */
export const videoRegionSourceAt = (clip: VideoMediaClip, time: number): number => videoClipSourceTime(clip, Math.min(Math.max(time - clip.start, 0), clip.duration));

/** Where a region shows on the timeline in this clip, or `null` when the clip plays none of it. */
export function videoRegionTimelineRange(clip: VideoMediaClip, region: Pick<VideoRegionMask, 'from' | 'to'>): { from: number; to: number } | null {
	const sFrom = videoClipSourceTime(clip, 0);
	const sTo = videoClipSourceTime(clip, clip.duration);
	if (region.to <= sFrom || region.from >= sTo) return null;
	const a = region.from <= sFrom ? 0 : videoClipTimeOfSource(clip, region.from);
	const b = region.to >= sTo ? clip.duration : videoClipTimeOfSource(clip, region.to);
	if (a === null) return null;
	return { from: clip.start + a, to: clip.start + (b ?? clip.duration) };
}

/** A fresh region id on a clip: `region1`, `region2`... */
export function nextVideoRegionId(clip: Pick<VideoMediaClip, 'regions'>): string {
	const used = new Set((clip.regions ?? []).map((r) => r.id));
	for (let n = 1; ; n++) if (!used.has(`region${n}`)) return `region${n}`;
}

/**
 * Checks bounds against the clip's picture (source px): refuses a region that misses the picture
 * entirely, so a typo in coordinates fails loudly instead of hiding nothing.
 */
export function checkVideoRegionInPicture(bounds: VideoRegionBounds, size: { width: number; height: number }, what = 'The region'): void {
	if (bounds.x >= size.width || bounds.y >= size.height || bounds.x + bounds.width <= 0 || bounds.y + bounds.height <= 0)
		throw new Error(`${what} (x ${bounds.x}, y ${bounds.y}, ${bounds.width} × ${bounds.height}) lies outside the picture, which is ${size.width} × ${size.height} source pixels; give bounds in the recording's pixels from its top left (get_video_asset_events gives pointer positions in the same pixels).`);
}

// ---------------------------------------------------------------------------------------------
// Edits (shared by the agent tools and the panels)
// ---------------------------------------------------------------------------------------------

/** A key given on the timeline: `time` timeline ms, bounds in source px. */
export interface VideoRegionTimelineKey extends VideoRegionBounds {
	time: number;
}

/** A region to add, with its times on the timeline (they are stored in source time). */
export interface VideoRegionMaskSpec {
	kind: VideoRegionMaskKind;
	/** Default: a box in the middle of the picture, 40% × 20% of it. */
	bounds?: VideoRegionBounds;
	/** Moving bounds, at least two (timeline ms within the clip). */
	keys?: VideoRegionTimelineKey[];
	/** Timeline ms within the clip (default the clip's start and end). */
	from?: number;
	to?: number;
	name?: string;
	style?: VideoRegionMaskStyle;
	blur?: number;
	pixelSize?: number;
	dim?: number;
}

/** A change to a region: fields to replace; `null` removes `keys`, `name`, `style`, `blur`, `pixelSize` or `dim`. */
export type VideoRegionMaskPatch = { [K in keyof VideoRegionMaskSpec]?: VideoRegionMaskSpec[K] | null };

const KIND_FIELDS: Record<VideoRegionMaskKind, readonly string[]> = { sensitive: ['style', 'blur', 'pixelSize'], highlight: ['dim'] };
const otherKind = (k: VideoRegionMaskKind): VideoRegionMaskKind => (k === 'sensitive' ? 'highlight' : 'sensitive');

/** Timeline ms checked against the clip and turned into source ms. */
function toSource(clip: VideoMediaClip, time: number, what: string): number {
	const end = clip.start + clip.duration;
	if (!Number.isFinite(time) || time < clip.start - 0.5 || time > end + 0.5) throw new Error(`${what} (${Math.round(time)} ms) must lie within clip "${clip.id}" (${Math.round(clip.start)}–${Math.round(end)} ms on the timeline).`);
	return Math.round(videoRegionSourceAt(clip, time) * 1000) / 1000;
}

/** A region (stored form) built from a spec, checked against the clip; throws with what is wrong. */
function buildRegion(project: VideoProject, clip: VideoMediaClip, asset: VideoAsset, id: string, spec: VideoRegionMaskSpec, current?: VideoRegionMask): VideoRegionMask {
	const size = videoRegionSourceSize(asset, project);
	const from = spec.from !== undefined ? toSource(clip, spec.from, '"from"') : (current?.from ?? videoRegionSourceAt(clip, clip.start));
	const to = spec.to !== undefined ? toSource(clip, spec.to, '"to"') : (current?.to ?? videoRegionSourceAt(clip, clip.start + clip.duration));
	if (!(to > from)) throw new Error(`"to" must be after "from": the region would ${to === from ? 'last no time' : 'end before it starts'} (source ${Math.round(from)}–${Math.round(to)} ms).`);
	const bounds = spec.bounds ?? current?.bounds ?? { x: Math.round(size.width * 0.3), y: Math.round(size.height * 0.4), width: Math.round(size.width * 0.4), height: Math.round(size.height * 0.2) };
	const raw: Record<string, unknown> = { id, kind: spec.kind, from, to, bounds };
	for (const k of ['name', 'style', 'blur', 'pixelSize', 'dim'] as const) if (spec[k] !== undefined) raw[k] = spec[k];
	if (spec.keys) raw.keys = spec.keys.map((k, i) => ({ t: toSource(clip, k.time, `keys[${i}].time`), x: k.x, y: k.y, width: k.width, height: k.height }));
	else if (current?.keys) raw.keys = current.keys;
	const region = parseVideoRegionMask(raw, 'region');
	checkVideoRegionInPicture(region.bounds, size, `Region "${id}"'s bounds`);
	region.keys?.forEach((k, i) => checkVideoRegionInPicture(k, size, `Region "${id}"'s key ${i + 1}`));
	return region;
}

/** The edit that adds a region mask to a clip (one undo step), and the region it adds. */
export function videoAddRegionMaskEdit(project: VideoProject, clipId: string, spec: VideoRegionMaskSpec): { edit: VideoEdit; region: VideoRegionMask } {
	const { clip, asset } = videoRegionMaskTarget(project, clipId);
	if (!VIDEO_REGION_MASK_KINDS.includes(spec.kind)) throw new Error(`"kind" must be ${VIDEO_REGION_MASK_KINDS.map((k) => `"${k}"`).join(' or ')}.`);
	for (const k of KIND_FIELDS[otherKind(spec.kind)])
		if (spec[k as keyof VideoRegionMaskSpec] !== undefined) throw new Error(`"${k}" is only for ${otherKind(spec.kind)} regions; a ${spec.kind} region takes ${KIND_FIELDS[spec.kind].join(', ')}.`);
	const region = buildRegion(project, clip, asset, nextVideoRegionId(clip), spec);
	return { edit: { op: 'update_clip', clip: clip.id, set: { regions: [...(clip.regions ?? []), region] } }, region };
}

/** The region with `id` on a clip, or a useful error naming the ones there are. */
function regionOn(clip: VideoMediaClip, id: string): VideoRegionMask {
	const region = clip.regions?.find((r) => r.id === id);
	if (!region) throw new Error(`Clip "${clip.id}" has no region "${id}"; ${clip.regions?.length ? `its regions are ${clip.regions.map((r) => `"${r.id}"`).join(', ')}` : 'it has none (add one with add_video_region_mask)'}.`);
	return region;
}

/**
 * The edit that changes a region mask. Changing `kind` drops the other kind's fields (a highlight
 * has no blur). Returns the region as it will be.
 */
export function videoUpdateRegionMaskEdit(project: VideoProject, clipId: string, id: string, patch: VideoRegionMaskPatch): { edit: VideoEdit; region: VideoRegionMask } {
	const { clip, asset } = videoRegionMaskTarget(project, clipId);
	const current = regionOn(clip, id);
	const given = Object.keys(patch).filter((k) => patch[k as keyof VideoRegionMaskPatch] !== undefined);
	if (!given.length) throw new Error('Nothing to change: give at least one of kind, bounds, keys, from, to, name, style, blur, pixelSize or dim.');
	const kind = patch.kind ?? current.kind;
	if (!VIDEO_REGION_MASK_KINDS.includes(kind)) throw new Error(`"kind" must be ${VIDEO_REGION_MASK_KINDS.map((k) => `"${k}"`).join(' or ')}.`);
	const other = KIND_FIELDS[otherKind(kind)];
	for (const k of other) {
		const v = patch[k as keyof VideoRegionMaskPatch];
		if (v !== undefined && v !== null) throw new Error(`"${k}" is only for ${otherKind(kind)} regions, and this one ${patch.kind ? 'becomes' : 'is'} ${kind}.`);
	}
	const base: Record<string, unknown> = { ...current, kind };
	for (const k of other) delete base[k];
	for (const [k, v] of Object.entries(patch)) if (v === null) delete base[k];
	const spec = { kind, ...Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== null && v !== undefined && k !== 'kind')) } as VideoRegionMaskSpec;
	// Keep what was stored unless it is replaced or removed.
	for (const k of ['name', 'style', 'blur', 'pixelSize', 'dim'] as const) if (spec[k] === undefined && base[k] !== undefined) (spec as unknown as Record<string, unknown>)[k] = base[k];
	const region = buildRegion(project, clip, asset, id, spec, base as unknown as VideoRegionMask);
	return { edit: { op: 'update_clip', clip: clip.id, set: { regions: (clip.regions ?? []).map((r) => (r.id === id ? region : r)) } }, region };
}

/** The edit that removes a region mask from a clip. */
export function videoRemoveRegionMaskEdit(project: VideoProject, clipId: string, id: string): { edit: VideoEdit; remaining: string[] } {
	const { clip } = videoRegionMaskTarget(project, clipId);
	regionOn(clip, id);
	const rest = (clip.regions ?? []).filter((r) => r.id !== id);
	return { edit: rest.length ? { op: 'update_clip', clip: clip.id, set: { regions: rest } } : { op: 'update_clip', clip: clip.id, remove: ['regions'] }, remaining: rest.map((r) => r.id) };
}
