/**
 * Frame styling (#555): the picture placed on a background with padding, rounded corners, a soft
 * shadow and an inset border, at the aspect ratio a destination expects. The project's tracks are
 * still composed at its own `width` × `height` (every clip's placement is unchanged); the style
 * gives the output size and the rect that composition is drawn into. Pure layout maths and markup,
 * shared by the SVG and canvas renderers and the ffmpeg export so they agree.
 */
import type { VideoFrameBackground, VideoFrameStyle, VideoProject } from './types.js';

/** Aspect presets for the output: a ratio, or `auto` (the project's own size grown by the padding). */
export const VIDEO_ASPECT_PRESETS = ['16:9', '1:1', '4:3', '9:16', '3:4', '4:5', 'auto'] as const;
export type VideoAspectPreset = (typeof VIDEO_ASPECT_PRESETS)[number];

/** What each preset is for, for pickers and the agent tool. */
export const VIDEO_ASPECT_PRESET_LABELS: Record<VideoAspectPreset, string> = {
	'16:9': '16:9 (YouTube, landscape)',
	'1:1': '1:1 (square feed posts)',
	'4:3': '4:3 (slides, classic)',
	'9:16': '9:16 (Reels, Shorts, TikTok)',
	'3:4': '3:4 (portrait)',
	'4:5': '4:5 (portrait feed posts)',
	auto: 'Auto (the project size plus the padding)'
};

/** Most padding allowed, as a fraction of the output's shorter side. */
export const VIDEO_FRAME_MAX_PADDING = 0.45;

const DEFAULT_SHADOW = { color: '#000000', intensity: 0.5, distance: 16, angle: 90, blur: 32 };
const DEFAULT_GRADIENT_ANGLE = 135;

export interface VideoRectBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A frame style worked out for a project: sizes in output pixels. */
export interface VideoResolvedFrameStyle {
	/** The output frame. */
	width: number;
	height: number;
	/** Where the composition (the project's `width` × `height`) is drawn, scaled to fit. */
	content: VideoRectBox;
	cornerRadius: number;
	shadow?: { color: string; opacity: number; dx: number; dy: number; blur: number };
	inset?: { width: number; color: string };
	background: { type: 'color'; color: string } | { type: 'gradient'; from: string; to: string; angle: number } | { type: 'image'; src: string; blur: number };
}

const even = (v: number) => Math.max(2, 2 * Math.round(v / 2));
const round = (v: number) => Math.round(v * 100) / 100;

/** The ratio (width / height) of a preset, or null for `auto`. */
export function videoAspectRatio(preset: VideoAspectPreset): number | null {
	if (preset === 'auto') return null;
	const [w, h] = preset.split(':').map(Number);
	return w / h;
}

/**
 * The output size for a preset: ratios keep the project's longer side (a 1920 × 1080 project at
 * 9:16 is 1080 × 1920; at 1:1, 1920 × 1920), `auto` grows the project's size by the padding on
 * every side. Even numbers, as encoders want.
 */
export function videoAspectSize(project: Pick<VideoProject, 'width' | 'height'>, preset: VideoAspectPreset, padding = 0): { width: number; height: number } {
	const ratio = videoAspectRatio(preset);
	if (ratio === null) {
		const p = Math.min(VIDEO_FRAME_MAX_PADDING, Math.max(0, padding));
		const pad = (p * Math.min(project.width, project.height)) / (1 - 2 * p);
		return { width: even(project.width + 2 * pad), height: even(project.height + 2 * pad) };
	}
	const long = Math.max(project.width, project.height);
	return ratio >= 1 ? { width: even(long), height: even(long / ratio) } : { width: even(long * ratio), height: even(long) };
}

/** The style's output size: its aspect preset, else its own width and height, else the project's. */
export function videoFrameOutputSize(project: Pick<VideoProject, 'width' | 'height' | 'frame'>): { width: number; height: number } {
	const style = project.frame;
	if (!style) return { width: project.width, height: project.height };
	if (style.aspect) return videoAspectSize(project, style.aspect, style.padding);
	return { width: style.width ?? project.width, height: style.height ?? project.height };
}

/** Works out a project's frame style (null when it has none): the output size and where the picture goes. */
export function resolveVideoFrameStyle(project: Pick<VideoProject, 'width' | 'height' | 'frame' | 'background'>): VideoResolvedFrameStyle | null {
	const style = project.frame;
	if (!style) return null;
	const { width, height } = videoFrameOutputSize(project);
	const pad = Math.min(VIDEO_FRAME_MAX_PADDING, Math.max(0, style.padding ?? 0)) * Math.min(width, height);
	const k = Math.min((width - 2 * pad) / project.width, (height - 2 * pad) / project.height);
	const cw = project.width * k;
	const ch = project.height * k;
	const content = { x: round((width - cw) / 2), y: round((height - ch) / 2), width: round(cw), height: round(ch) };
	const cornerRadius = round(Math.min(Math.max(0, style.cornerRadius ?? 0), content.width / 2, content.height / 2));
	const out: VideoResolvedFrameStyle = { width, height, content, cornerRadius, background: resolveBackground(style.background, project.background) };
	if (style.shadow) {
		const s = { ...DEFAULT_SHADOW, ...style.shadow };
		const a = (s.angle * Math.PI) / 180;
		if (s.intensity > 0) out.shadow = { color: s.color, opacity: Math.min(1, s.intensity), dx: round(Math.cos(a) * s.distance), dy: round(Math.sin(a) * s.distance), blur: Math.max(0, s.blur) };
	}
	if (style.inset && style.inset.width > 0) out.inset = { width: style.inset.width, color: style.inset.color };
	return out;
}

function resolveBackground(bg: VideoFrameBackground | undefined, fallback: string | undefined): VideoResolvedFrameStyle['background'] {
	if (bg === undefined) return { type: 'color', color: fallback ?? '#000000' };
	if (typeof bg === 'string') return { type: 'color', color: bg };
	if (bg.type === 'gradient') return { type: 'gradient', from: bg.from, to: bg.to, angle: bg.angle ?? DEFAULT_GRADIENT_ANGLE };
	return { type: 'image', src: bg.src, blur: bg.blur ?? 0 };
}

/** Where a point of the composition lands in the output (identity without a style). */
export function videoContentToOutput(style: VideoResolvedFrameStyle | null, project: Pick<VideoProject, 'width' | 'height'>, x: number, y: number): [number, number] {
	if (!style) return [x, y];
	return [style.content.x + (x * style.content.width) / project.width, style.content.y + (y * style.content.height) / project.height];
}

/**
 * The content rect as fractions of the output (left, top, width, height in 0–1), for laying an
 * overlay in composition coordinates over a preview of the whole output.
 */
export function videoContentFraction(project: Pick<VideoProject, 'width' | 'height' | 'frame' | 'background'>): { left: number; top: number; width: number; height: number } {
	const style = resolveVideoFrameStyle(project);
	if (!style) return { left: 0, top: 0, width: 1, height: 1 };
	return { left: style.content.x / style.width, top: style.content.y / style.height, width: style.content.width / style.width, height: style.content.height / style.height };
}

/** A gradient's start and end as fractions of the box, from a CSS angle (0 up, 90 right, 135 to the bottom right). */
export function videoGradientEnds(angle: number): { x1: number; y1: number; x2: number; y2: number } {
	const a = (angle * Math.PI) / 180;
	const dx = Math.sin(a) / 2;
	const dy = -Math.cos(a) / 2;
	const r = (v: number) => Math.round(v * 10000) / 10000;
	return { x1: r(0.5 - dx), y1: r(0.5 - dy), x2: r(0.5 + dx), y2: r(0.5 + dy) };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Wraps a composition's SVG (`inner`, a whole `<svg>` of the project's size) in the frame style:
 * the background, the shadow, the picture clipped to its rounded rect and the inset border.
 */
export function videoFrameStyleSvg(style: VideoResolvedFrameStyle, project: Pick<VideoProject, 'width' | 'height'>, inner: string): string {
	const { content: c, cornerRadius: r } = style;
	const defs: string[] = [];
	let bg: string;
	if (style.background.type === 'color') bg = `<rect width="100%" height="100%" fill="${esc(style.background.color)}"/>`;
	else if (style.background.type === 'gradient') {
		const e = videoGradientEnds(style.background.angle);
		defs.push(`<linearGradient id="vf-bg" x1="${e.x1}" y1="${e.y1}" x2="${e.x2}" y2="${e.y2}"><stop offset="0" stop-color="${esc(style.background.from)}"/><stop offset="1" stop-color="${esc(style.background.to)}"/></linearGradient>`);
		bg = `<rect width="100%" height="100%" fill="url(#vf-bg)"/>`;
	} else {
		const blur = style.background.blur;
		if (blur > 0) defs.push(`<filter id="vf-bgblur" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${round(blur / 2)}"/></filter>`);
		bg = `<rect width="100%" height="100%" fill="#000000"/><image href="${esc(style.background.src)}" x="0" y="0" width="${style.width}" height="${style.height}" preserveAspectRatio="xMidYMid slice"${blur > 0 ? ' filter="url(#vf-bgblur)"' : ''}/>`;
	}
	let shadow = '';
	if (style.shadow) {
		const s = style.shadow;
		if (s.blur > 0) defs.push(`<filter id="vf-shadow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(s.blur / 2)}"/></filter>`);
		shadow = `<rect x="${round(c.x + s.dx)}" y="${round(c.y + s.dy)}" width="${c.width}" height="${c.height}" rx="${r}" fill="${esc(s.color)}" fill-opacity="${s.opacity}"${s.blur > 0 ? ' filter="url(#vf-shadow)"' : ''}/>`;
	}
	defs.push(`<clipPath id="vf-clip"><rect x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" rx="${r}"/></clipPath>`);
	const nested = inner.replace(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]*>/, `<svg x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" viewBox="0 0 ${project.width} ${project.height}" preserveAspectRatio="none">`);
	const inset = style.inset
		? `<rect x="${round(c.x + style.inset.width / 2)}" y="${round(c.y + style.inset.width / 2)}" width="${round(c.width - style.inset.width)}" height="${round(c.height - style.inset.width)}" rx="${round(Math.max(0, r - style.inset.width / 2))}" fill="none" stroke="${esc(style.inset.color)}" stroke-width="${style.inset.width}"/>`
		: '';
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${style.width} ${style.height}" width="${style.width}" height="${style.height}"><defs>${defs.join('')}</defs>${bg}${shadow}<g clip-path="url(#vf-clip)">${nested}</g>${inset}</svg>`;
}

/**
 * An ffmpeg `geq` alpha factor (0 or 1) that is 1 inside a rounded rect at (x, y) of `w` × `h`
 * with radius `r`, in the plane's pixels.
 */
export function videoRoundedRectExpr(x: number, y: number, w: number, h: number, r: number): string {
	const f = (v: number) => String(Math.round(v * 100) / 100);
	const x1 = x + w - 1;
	const y1 = y + h - 1;
	return `between(X,${f(x)},${f(x1)})*between(Y,${f(y)},${f(y1)})*lte(pow(max(0,max(${f(x + r)}-X,X-${f(x1 - r)})),2)+pow(max(0,max(${f(y + r)}-Y,Y-${f(y1 - r)})),2),${f(r * r)})`;
}

const isColor = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
function number(v: unknown, path: string, min: number, max: number): number | undefined {
	if (v === undefined) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v)) bad(path, 'must be a number');
	if ((v as number) < min || (v as number) > max) bad(path, `must be between ${min} and ${max}`);
	return v as number;
}
function keys(v: Record<string, unknown>, allowed: string[], path: string) {
	const unknown = Object.keys(v).find((k) => !allowed.includes(k));
	if (unknown) bad(`${path}.${unknown}`, `is not a field here; use ${allowed.join(', ')}`);
}
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Checks a frame style (see `VideoFrameStyle`), throwing an error that names the field and what it takes. */
export function parseVideoFrameStyle(v: unknown, path = 'frame'): VideoFrameStyle | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, 'must be an object { aspect, padding, cornerRadius, shadow, inset, background }');
	keys(v, ['aspect', 'width', 'height', 'padding', 'cornerRadius', 'shadow', 'inset', 'background'], path);
	if (v.aspect !== undefined && !VIDEO_ASPECT_PRESETS.includes(v.aspect as VideoAspectPreset)) bad(`${path}.aspect`, `must be one of ${VIDEO_ASPECT_PRESETS.map((p) => `"${p}"`).join(', ')}`);
	if (v.aspect !== undefined && (v.width !== undefined || v.height !== undefined)) bad(`${path}.aspect`, 'sets the output size, so leave width and height out (or give them without an aspect)');
	let shadow: VideoFrameStyle['shadow'];
	if (v.shadow !== undefined) {
		if (!isObj(v.shadow)) bad(`${path}.shadow`, 'must be an object { intensity, distance, angle, blur, color }');
		const s = v.shadow as Record<string, unknown>;
		keys(s, ['intensity', 'distance', 'angle', 'blur', 'color'], `${path}.shadow`);
		if (s.color !== undefined && !isColor(s.color)) bad(`${path}.shadow.color`, 'must be a CSS colour');
		shadow = compact({ intensity: number(s.intensity, `${path}.shadow.intensity`, 0, 1), distance: number(s.distance, `${path}.shadow.distance`, 0, 1000), angle: number(s.angle, `${path}.shadow.angle`, -360, 360), blur: number(s.blur, `${path}.shadow.blur`, 0, 1000), color: s.color as string | undefined });
	}
	let inset: VideoFrameStyle['inset'];
	if (v.inset !== undefined) {
		if (!isObj(v.inset)) bad(`${path}.inset`, 'must be an object { width, color }');
		const i = v.inset as Record<string, unknown>;
		keys(i, ['width', 'color'], `${path}.inset`);
		if (!isColor(i.color)) bad(`${path}.inset.color`, 'must be a CSS colour');
		inset = { width: number(i.width, `${path}.inset.width`, 0, 200) ?? bad(`${path}.inset.width`, 'is needed (px)'), color: i.color as string };
	}
	let background: VideoFrameBackground | undefined;
	if (v.background !== undefined) {
		const b = v.background;
		if (typeof b === 'string') background = isColor(b) ? b : bad(`${path}.background`, 'must be a CSS colour or { type: "gradient" | "image", … }');
		else if (isObj(b) && b.type === 'gradient') {
			keys(b, ['type', 'from', 'to', 'angle'], `${path}.background`);
			if (!isColor(b.from) || !isColor(b.to)) bad(`${path}.background`, 'is a gradient, which needs "from" and "to" colours');
			background = compact({ type: 'gradient' as const, from: b.from as string, to: b.to as string, angle: number(b.angle, `${path}.background.angle`, -360, 360) });
		} else if (isObj(b) && b.type === 'image') {
			keys(b, ['type', 'src', 'blur'], `${path}.background`);
			if (typeof b.src !== 'string' || !b.src) bad(`${path}.background.src`, 'must be the image\'s URL or path');
			background = compact({ type: 'image' as const, src: b.src as string, blur: number(b.blur, `${path}.background.blur`, 0, 200) });
		} else bad(`${path}.background`, 'must be a CSS colour, { type: "gradient", from, to, angle } or { type: "image", src, blur }');
	}
	return compact({
		aspect: v.aspect as VideoAspectPreset | undefined,
		width: v.width === undefined ? undefined : number(v.width, `${path}.width`, 16, 16384),
		height: v.height === undefined ? undefined : number(v.height, `${path}.height`, 16, 16384),
		padding: number(v.padding, `${path}.padding`, 0, VIDEO_FRAME_MAX_PADDING),
		cornerRadius: number(v.cornerRadius, `${path}.cornerRadius`, 0, 4096),
		shadow,
		inset,
		background
	});
}

/**
 * A frame style with `patch` merged in, as `set_video_frame_style` and the style panels change it:
 * fields given replace the current ones (a shadow merges field by field), `null` removes one, an
 * aspect replaces a custom size and a custom size replaces an aspect. Checked; `null` when nothing
 * is left. Throws when only one of width and height is set.
 */
export function mergeVideoFrameStyle(current: VideoFrameStyle | undefined, patch: Record<string, unknown>): VideoFrameStyle | null {
	const next: Record<string, unknown> = { ...current };
	for (const [k, v] of Object.entries(patch)) {
		if (v === undefined) continue;
		if (v === null) delete next[k];
		else if (k === 'shadow' && isObj(next.shadow) && isObj(v)) next[k] = { ...next.shadow, ...v };
		else next[k] = v;
	}
	if (patch.aspect) {
		delete next.width;
		delete next.height;
	} else if (patch.width !== undefined || patch.height !== undefined) delete next.aspect;
	if ((next.width === undefined) !== (next.height === undefined)) throw new Error('Give both width and height for a custom output size (or an aspect instead).');
	const style = parseVideoFrameStyle(next, 'frame');
	return style && Object.keys(style).length ? style : null;
}
