import { videoFrameOutputSize, videoFrameStyleSvg, videoGradientEnds, type VideoResolvedFrameStyle } from './frame-style.js';
import { videoFrameAt, videoLayersWithoutTransitionEffects, type VideoFrame, type VideoLayer, type VideoRect } from './evaluate.js';
import { videoCursorDrawing, type VideoCursorDrawing } from './cursor.js';
import { videoGradeCssFilter, videoGradeSvgDefs, videoGradeSvgFilter } from './grade.js';
import { applyVideoLutToPixels, type VideoLut } from './lut.js';
import { formatVideoTimecode } from './timeline.js';
import { videoMaskSvgPath, type VideoLayerMask } from './mask.js';
import { videoMotionBlurCopies } from './motion-blur.js';
import { videoLumaFallbackOpacity, videoLumaGridSize, videoLumaImageValues, videoLumaMapDataUrl, videoLumaMapGrid, videoLumaMask, videoLumaRamps, type VideoLayerLuma, type VideoLumaRamp } from './luma.js';
import type { VideoLayerRegion } from './regions.js';
import type { VideoProject } from './types.js';
import { videoEffectFrameTime, videoEffectLayerKey, type VideoEffectJob, type VideoEffectsEngine } from './effects.js';
import type { EffectPixels } from '../effects/types.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v: number) => String(Math.round(v * 100) / 100);
const n4 = (v: number) => String(Math.round(v * 10000) / 10000);

/** Radius of an iris `progress` (0–1) open: from nothing to the frame's corners. */
export const videoIrisRadius = (frame: { width: number; height: number }, progress: number): number => progress * Math.hypot(frame.width / 2, frame.height / 2);

/** The part of a rect a wipe shows. */
export function videoWipeRect(rect: VideoRect, wipe: NonNullable<VideoLayer['wipe']>): VideoRect {
	const { direction, progress } = wipe;
	const w = rect.width * progress;
	const h = rect.height * progress;
	if (direction === 'right') return { ...rect, width: w };
	if (direction === 'left') return { ...rect, x: rect.x + rect.width - w, width: w };
	if (direction === 'down') return { ...rect, height: h };
	return { ...rect, y: rect.y + rect.height - h, height: h };
}

export interface VideoSvgOptions {
	/**
	 * The picture for a media layer: return an href (URL or data URL) to draw, or `null` for a
	 * labelled placeholder. Default: images use `src`, videos their `poster`, else a placeholder.
	 */
	imageFor?: (layer: VideoLayer, frame: VideoFrame) => string | null;
	/** Frame rate for the timecode on placeholders (default 30). */
	fps?: number;
	/** The loaded table of a grade's LUT `src`; drawn as an approximation (curves and a matrix). Without it LUTs are left out. */
	lutFor?: (src: string) => VideoLut | null | undefined;
}

/**
 * A frame as standalone SVG: images and posters as `<image>`, video without one as a labelled box.
 * Provider effects cannot be drawn in SVG: clips show without their effects, effect clips as a
 * labelled box and effect transitions as crossfades.
 * A compound clip is a `<g>` (isolated, so blends inside it mix only with its own layers) holding
 * its sequence's layers scaled into its rect, with its opacity, blend, grade filter and clips on it.
 * A layer with motion blur is an isolated `<g data-motion-blur>` of its copies, each at 1/n opacity
 * and added (`mix-blend-mode: plus-lighter`), so they average as the canvas's do.
 */
export function videoFrameToSvg(frame: VideoFrame, options: VideoSvgOptions = {}, assets: VideoProject['assets'] = []): string {
	const defs: string[] = [];
	const posters = new Map(assets.map((a) => [a.id, a.poster]));
	/** Luma map images already in the defs, by href: each is embedded once and used by every mask that reads it. */
	const lumaImages = new Map<string, string>();
	const draw = (layers: readonly VideoLayer[], prefix: string): string =>
		videoLayersWithoutTransitionEffects(layers)
			.map((layer, index) => {
				const i = `${prefix}${index}`;
				let item: string;
				if (layer.motionBlur) {
					// Motion blur (#560): the copies averaged (each at 1/n, added), then laid down with the layer's opacity and blend.
					const copies = videoMotionBlurCopies(layer);
					const share = n4(1 / copies.length);
					const style = ['isolation:isolate', ...(layer.blend ? [`mix-blend-mode:${layer.blend === 'add' ? 'plus-lighter' : layer.blend}`] : [])];
					const body = copies.map((c, k) => `<g opacity="${share}" style="mix-blend-mode:plus-lighter">${drawOne(c, `${i}b${k}`)}</g>`).join('');
					item = `<g data-motion-blur="${esc(layer.clip)}"${layer.opacity < 1 ? ` opacity="${n(layer.opacity)}"` : ''} style="${style.join(';')}">${body}</g>`;
				} else item = drawOne(layer, i);
				// The cursor (#558) over the picture: placed and turned with it, not graded, masked, clipped or blurred.
				const cursor = videoCursorDrawing(layer);
				if (cursor) item += videoCursorSvg(cursor, layer.clip);
				return item;
			})
			.join('');
	/** One layer's markup, without its cursor; `i` makes its defs' ids unique. */
	const drawOne = (layer: VideoLayer, i: string): string => {
		const { rect } = layer;
		const attrs: string[] = [];
		const style: string[] = [];
		if (layer.opacity < 1) attrs.push(`opacity="${n(layer.opacity)}"`);
		if (layer.blend) style.push(`mix-blend-mode:${layer.blend === 'add' ? 'plus-lighter' : layer.blend}`);
		if (layer.layers) style.push('isolation:isolate');
		if (style.length) attrs.push(`style="${style.join(';')}"`);
		if (layer.grade) {
			defs.push(videoGradeSvgFilter(`g${i}`, layer.grade, layer.grade.lut ? options.lutFor?.(layer.grade.lut.src) : null));
			attrs.push(`filter="url(#g${i})"`);
		}
		if (layer.rotation) attrs.push(`transform="rotate(${n(layer.rotation)} ${n(rect.x + rect.width / 2)} ${n(rect.y + rect.height / 2)})"`);
		if (layer.wipe) {
			const r = videoWipeRect(rect, layer.wipe);
			defs.push(`<clipPath id="w${i}"><rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.width)}" height="${n(r.height)}"/></clipPath>`);
			attrs.push(`clip-path="url(#w${i})"`);
		}
		const box = `x="${n(rect.x)}" y="${n(rect.y)}" width="${n(rect.width)}" height="${n(rect.height)}"`;
		let inner = '';
		if (layer.layers) {
			// The sequence's frame is the project's size: scale it into the compound's rect.
			inner = `<g transform="translate(${n(rect.x)} ${n(rect.y)}) scale(${n4(rect.width / frame.width)} ${n4(rect.height / frame.height)})">${draw(layer.layers, `${i}-`)}</g>`;
		} else if (layer.type === 'color') inner = `<rect ${box} fill="${esc(layer.color ?? '#000000')}"/>`;
		else if (layer.type === 'text' && layer.text?.words) {
			// A caption revealed word by word (#557): each word placed on its own.
			const t = layer.text;
			const at = videoTextWordPlacement(rect, t, (l) => l.length * t.fontSize * 0.6);
			if (at.box) inner += `<rect x="${n(at.box.x)}" y="${n(at.box.y)}" width="${n(at.box.width)}" height="${n(at.box.height)}" fill="${esc(t.background!)}"/>`;
			inner += at.words.map((w) => `<text x="${n(w.x)}" y="${n(w.y)}"${w.opacity < 1 ? ` opacity="${n(w.opacity)}"` : ''} dominant-baseline="central" font-family="${esc(t.fontFamily)}" font-size="${n(t.fontSize)}" font-weight="${t.fontWeight}" fill="${esc(t.color)}">${esc(w.text)}</text>`).join('');
		} else if (layer.type === 'text' && layer.text) {
			const t = layer.text;
			const at = videoTextPlacement(rect, t, (l) => l.length * t.fontSize * 0.6);
			if (at.box) inner += `<rect x="${n(at.box.x)}" y="${n(at.box.y)}" width="${n(at.box.width)}" height="${n(at.box.height)}" fill="${esc(t.background!)}"/>`;
			const anchor = at.align === 'left' ? 'start' : at.align === 'right' ? 'end' : 'middle';
			inner += `<text x="${n(at.x)}" text-anchor="${anchor}" dominant-baseline="central" font-family="${esc(t.fontFamily)}" font-size="${n(t.fontSize)}" font-weight="${t.fontWeight}" fill="${esc(t.color)}">${at.lines.map((l) => `<tspan x="${n(at.x)}" y="${n(l.y)}">${esc(l.text)}</tspan>`).join('')}</text>`;
		} else {
			const href = options.imageFor ? options.imageFor(layer, frame) : layer.assetKind === 'image' ? (layer.src ?? null) : (posters.get(layer.asset ?? '') ?? null);
			if (href) inner = `<image href="${esc(href)}" ${box} preserveAspectRatio="none"/>`;
			else {
				const label = layer.generator ? `Effect: ${layer.generator.name ?? layer.generator.effect}` : `${layer.asset ?? layer.clip} · ${formatVideoTimecode(layer.sourceTime ?? 0, options.fps ?? 30)}`;
				const size = Math.max(10, Math.min(rect.height / 8, rect.width / Math.max(8, label.length * 0.6)));
				inner = `<rect ${box} fill="#334155" stroke="#94a3b8" stroke-width="2"/><text x="${n(rect.x + rect.width / 2)}" y="${n(rect.y + rect.height / 2)}" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-size="${n(size)}" fill="#e2e8f0">${esc(label)}</text>`;
			}
			// Region masks (#561) inside the picture, so they turn, grade, mask and fade with it.
			if (layer.regions?.length) inner += videoRegionsSvg(layer, href, i, defs);
		}
		if (layer.mask) {
			// Inside the layer's rotation, so the mask turns with the picture; feathered with a blur.
			const m = layer.mask;
			const blur = m.feather > 0 ? `<filter id="mf${i}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(m.feather / 2)}"/></filter>` : '';
			if (blur) defs.push(blur);
			const shape = `<path d="${videoMaskSvgPath(m)}" fill="${m.inverted ? 'black' : 'white'}"${blur ? ` filter="url(#mf${i})"` : ''}/>`;
			defs.push(`<mask id="m${i}" maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">${m.inverted ? '<rect x="-100000" y="-100000" width="200000" height="200000" fill="white"/>' : ''}${shape}</mask>`);
			inner = `<g mask="url(#m${i})">${inner}</g>`;
		}
		let item = attrs.length ? `<g ${attrs.join(' ')}>${inner}</g>` : inner;
		if (layer.iris) {
			// Outside the layer's own transform, so the circle stays on the frame's centre.
			defs.push(`<clipPath id="i${i}"><circle cx="${n(frame.width / 2)}" cy="${n(frame.height / 2)}" r="${n(videoIrisRadius(frame, layer.iris.progress))}"/></clipPath>`);
			item = `<g clip-path="url(#i${i})">${item}</g>`;
		}
		// A luma-map transition (#654): also outside the transform, masked through the map in frame pixels.
		if (layer.luma) item = videoLumaSvg(item, layer.luma, i, frame, defs, lumaImages);
		return item;
	};
	const body = draw(frame.layers, '');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(frame.width)} ${n(frame.height)}" width="${n(frame.width)}" height="${n(frame.height)}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<rect width="100%" height="100%" fill="${esc(frame.background)}"/>${body}</svg>`;
	return frame.style ? videoFrameStyleSvg(frame.style, frame, svg) : svg;
}

const lumaFuncs = (r: VideoLumaRamp) => ['R', 'G', 'B'].map((c) => `<feFunc${c} type="linear" slope="${r.slope}" intercept="${r.intercept}"/>`).join('');

/**
 * A layer's luma-map mask as SVG (#654): the map (the procedural map's grid as a grey PNG, or the
 * image asset) stretched over the frame and run through `feComponentTransfer` with the same
 * straight-line ramps the canvas uses (`videoLumaRamps`), in sRGB so the values are not converted;
 * the border band multiplies its outer ramp by the hole with `feComposite` arithmetic. The map is
 * a raster of our own noise rather than `feTurbulence`, whose noise no other renderer can match.
 */
function videoLumaSvg(item: string, l: VideoLayerLuma, i: string, frame: VideoFrame, defs: string[], images: Map<string, string>): string {
	const href = l.luma.map === 'image' ? (l.src ?? null) : videoLumaMapDataUrl(l.luma, frame.width, frame.height);
	const r = videoLumaRamps(l.progress, l.luma);
	if (!href || (l.part === 'border' && !r.outer)) {
		const o = videoLumaFallbackOpacity(l);
		return o > 0 ? `<g opacity="${n4(o)}">${item}</g>` : '';
	}
	const W = n(frame.width);
	const H = n(frame.height);
	let image = images.get(href);
	if (!image) {
		image = `lmi${i}`;
		images.set(href, image);
		defs.push(`<image id="${image}" href="${esc(href)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`);
	}
	const grey = l.luma.map === 'image' ? '<feColorMatrix type="saturate" values="0" result="v"/>' : '';
	const from = grey ? 'v' : 'SourceGraphic';
	const body =
		l.part === 'reveal'
			? `<feComponentTransfer in="${from}">${lumaFuncs(r.reveal)}</feComponentTransfer>`
			: `<feComponentTransfer in="${from}" result="o">${lumaFuncs(r.outer!)}</feComponentTransfer><feComponentTransfer in="${from}" result="h">${lumaFuncs(r.hole)}</feComponentTransfer><feComposite in="o" in2="h" operator="arithmetic" k1="1" k2="0" k3="0" k4="0"/>`;
	defs.push(`<filter id="lf${i}" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}" color-interpolation-filters="sRGB">${grey}${body}</filter>`);
	defs.push(`<mask id="lm${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><use href="#${image}" filter="url(#lf${i})"/></mask>`);
	return `<g mask="url(#lm${i})" data-luma="${l.part}">${item}</g>`;
}

/** Where a title's lines and box go in its rect: centred, or against a side or corner (`anchor`) inside `margin`. */
export function videoTextPlacement(
	rect: VideoRect,
	t: NonNullable<VideoLayer['text']>,
	widthOf: (line: string) => number
): { align: 'left' | 'center' | 'right'; x: number; lines: { text: string; y: number }[]; box?: VideoRect } {
	const lines = t.text.split('\n');
	const lh = t.fontSize * 1.2;
	const anchor = t.anchor ?? 'center';
	const margin = t.margin ?? 0;
	// The box behind the text pads it by half the font size across and a fifth down.
	const padX = t.background ? t.fontSize / 2 : 0;
	const padY = t.background ? t.fontSize * 0.2 : 0;
	const height = lh * lines.length;
	const cy = anchor.startsWith('top') ? rect.y + margin + padY + height / 2 : anchor.startsWith('bottom') ? rect.y + rect.height - margin - padY - height / 2 : rect.y + rect.height / 2;
	const align = anchor === 'left' || anchor.endsWith('-left') ? 'left' : anchor === 'right' || anchor.endsWith('-right') ? 'right' : 'center';
	const x = align === 'left' ? rect.x + margin + padX : align === 'right' ? rect.x + rect.width - margin - padX : rect.x + rect.width / 2;
	const top = cy - (lh * (lines.length - 1)) / 2;
	const out = lines.map((text, k) => ({ text, y: top + k * lh }));
	if (!t.background) return { align, x, lines: out };
	const w = Math.max(...lines.map(widthOf)) + 2 * padX;
	const h = height + 2 * padY;
	const bx = align === 'left' ? x - padX : align === 'right' ? x + padX - w : x - w / 2;
	return { align, x, lines: out, box: { x: bx, y: cy - h / 2, width: w, height: h } };
}

/**
 * Where each word of a caption revealed word by word goes (#557), left edges and centre lines, and
 * the box behind it. `growth` "whole" keeps every word at its final place (the box is the whole
 * caption's from the start); "left" keeps the line's final left edge and grows the box with the
 * words said; "center" lays out only the words said, centred, so the line grows outward. Words
 * not yet said are left out; a word sliding in sits `dy` below its place.
 */
export function videoTextWordPlacement(
	rect: VideoRect,
	t: NonNullable<VideoLayer['text']>,
	widthOf: (text: string) => number
): { words: { text: string; x: number; y: number; opacity: number }[]; box?: VideoRect } {
	const all = t.words ?? [];
	const growth = t.growth ?? 'whole';
	const lineCount = Math.max(1, ...all.map((w) => w.line + 1));
	// Line centres and the anchor's x, as a title of this many lines would have them.
	const base = videoTextPlacement(rect, { ...t, text: Array.from({ length: lineCount }, () => 'x').join('\n'), background: undefined, words: undefined }, () => 0);
	const space = widthOf(' ');
	const width = (ws: readonly { text: string }[]) => ws.reduce((sum, w) => sum + widthOf(w.text), 0) + space * Math.max(0, ws.length - 1);
	const out: { text: string; x: number; y: number; opacity: number }[] = [];
	let left = Infinity;
	let right = -Infinity;
	for (let k = 0; k < lineCount; k++) {
		const line = all.filter((w) => w.line === k);
		const laid = growth === 'center' ? line.filter((w) => w.started) : line;
		const full = width(laid);
		let x = base.align === 'left' ? base.x : base.align === 'right' ? base.x - full : base.x - full / 2;
		const y = base.lines[k].y;
		for (const w of laid) {
			const ww = widthOf(w.text);
			if (growth === 'whole' || w.started) {
				left = Math.min(left, x);
				right = Math.max(right, x + ww);
			}
			if (w.opacity > 0) out.push({ text: w.text, x, y: y + w.dy, opacity: Math.min(1, w.opacity) });
			x += ww + space;
		}
	}
	if (!t.background || !(right > left)) return { words: out };
	const padX = t.fontSize / 2;
	const padY = t.fontSize * 0.2;
	const lh = t.fontSize * 1.2;
	const cy = (base.lines[0].y + base.lines[lineCount - 1].y) / 2;
	const h = lh * lineCount + 2 * padY;
	return { words: out, box: { x: left - padX, y: cy - h / 2, width: right - left + 2 * padX, height: h } };
}

/** What a sensitive region shows when it cannot be blurred or pixelated: an opaque fill, so the secret never shows. */
export const VIDEO_REGION_FALLBACK_FILL = '#6b7280';

const regionPathD = (points: readonly [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('') + 'Z';

/** The dim of a layer's highlight regions as an even-odd path: the picture's rect with each region cut out, at the strongest dim. */
export function videoHighlightPath(layer: Pick<VideoLayer, 'rect' | 'regions'>): { d: string; dim: number } | null {
	const highlights = (layer.regions ?? []).filter((r) => r.kind === 'highlight');
	if (!highlights.length) return null;
	const { x, y, width, height } = layer.rect;
	const outer: [number, number][] = [
		[x, y],
		[x + width, y],
		[x + width, y + height],
		[x, y + height]
	];
	return { d: [outer, ...highlights.map((r) => r.points)].map(regionPathD).join(''), dim: Math.max(...highlights.map((r) => r.dim ?? 0)) };
}

/** Region masks as SVG over a layer's picture (`href`, or a placeholder when null); their defs go in `defs`. */
function videoRegionsSvg(layer: VideoLayer, href: string | null, i: string, defs: string[]): string {
	const { rect } = layer;
	let out = '';
	(layer.regions ?? []).forEach((r: VideoLayerRegion, j) => {
		if (r.kind !== 'sensitive') return;
		const id = `${i}-${j}`;
		if (!href) {
			out += `<path data-region="${esc(r.id)}" d="${regionPathD(r.points)}" fill="${VIDEO_REGION_FALLBACK_FILL}"/>`;
			return;
		}
		defs.push(`<clipPath id="rc${id}"><path d="${regionPathD(r.points)}"/></clipPath>`);
		if (r.style === 'pixelate') {
			// The usual SVG mosaic: one dot per cell, tiled, keeps one colour per cell, which dilate spreads over it.
			const c = r.pixelSize ?? 16;
			const b = r.rect;
			defs.push(
				`<filter id="rf${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}"><feFlood x="${n(b.x + c / 2)}" y="${n(b.y + c / 2)}" width="1" height="1"/><feComposite x="${n(b.x)}" y="${n(b.y)}" width="${n(c)}" height="${n(c)}"/><feTile result="cells"/><feComposite in="SourceGraphic" in2="cells" operator="in"/><feMorphology operator="dilate" radius="${n(c / 2)}"/></filter>`
			);
		} else defs.push(`<filter id="rf${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${n(r.blur ?? 24)}"/></filter>`);
		out += `<g data-region="${esc(r.id)}" clip-path="url(#rc${id})"><image href="${esc(href)}" x="${n(rect.x)}" y="${n(rect.y)}" width="${n(rect.width)}" height="${n(rect.height)}" preserveAspectRatio="none" filter="url(#rf${id})"/></g>`;
	});
	const dim = videoHighlightPath(layer);
	if (dim) out += `<path data-region="highlight" d="${dim.d}" fill-rule="evenodd" fill="#000000" opacity="${n4(dim.dim)}"/>`;
	return out;
}

/**
 * Draws a layer's region masks over its picture, in the context's current transform (the layer's
 * rotation applied): sensitive regions blurred (the context's `filter`) or pixelated (through a
 * scratch canvas, `options.scratch` slot 7000), or an opaque fill where the context can do
 * neither; then everything outside the highlight regions dimmed.
 */
function paintVideoRegions(ctx: VideoCanvasContext, layer: VideoLayer, source: CanvasImageSource | null, scale: number, options: VideoDrawOptions) {
	const p = ctx as VideoCanvasContext & PathContext & { imageSmoothingEnabled?: boolean };
	if (!p.moveTo || !p.lineTo || !p.closePath || !p.fill) return;
	const trace = (points: readonly [number, number][]) => {
		points.forEach(([x, y], i) => (i ? p.lineTo!(x, y) : p.moveTo!(x, y)));
		p.closePath!();
	};
	const { rect } = layer;
	for (const r of layer.regions ?? []) {
		if (r.kind !== 'sensitive') continue;
		ctx.save();
		ctx.beginPath();
		trace(r.points);
		ctx.clip();
		let drawn = false;
		if (source && r.style !== 'pixelate' && 'filter' in ctx) {
			const before = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
			ctx.filter = `${before}blur(${Math.max(0.5, (r.blur ?? 24) * scale)}px)`;
			ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height);
			drawn = true;
		} else if (source && r.style === 'pixelate') {
			const c = r.pixelSize ?? 16;
			const cw = Math.max(1, Math.ceil(r.rect.width / c));
			const ch = Math.max(1, Math.ceil(r.rect.height / c));
			const s = options.scratch?.(cw, ch, 7000);
			if (s) {
				const g = s.ctx;
				g.save();
				g.setTransform(1, 0, 0, 1, 0, 0);
				g.clearRect(0, 0, cw, ch);
				g.setTransform(1 / c, 0, 0, 1 / c, -r.rect.x / c, -r.rect.y / c);
				g.globalAlpha = 1;
				g.globalCompositeOperation = 'source-over';
				g.drawImage(source, rect.x, rect.y, rect.width, rect.height);
				g.restore();
				p.imageSmoothingEnabled = false;
				ctx.drawImage(s.canvas, 0, 0, cw, ch, r.rect.x, r.rect.y, cw * c, ch * c);
				drawn = true;
			}
		}
		if (!drawn) {
			ctx.fillStyle = VIDEO_REGION_FALLBACK_FILL;
			ctx.fillRect(r.rect.x, r.rect.y, r.rect.width, r.rect.height);
		}
		ctx.restore();
	}
	const highlights = (layer.regions ?? []).filter((r) => r.kind === 'highlight');
	if (highlights.length) {
		ctx.save();
		ctx.globalAlpha *= Math.max(...highlights.map((r) => r.dim ?? 0));
		ctx.fillStyle = '#000000';
		ctx.beginPath();
		trace([
			[rect.x, rect.y],
			[rect.x + rect.width, rect.y],
			[rect.x + rect.width, rect.y + rect.height],
			[rect.x, rect.y + rect.height]
		]);
		for (const r of highlights) trace(r.points);
		(p.fill as (rule?: CanvasFillRule) => void)('evenodd');
		ctx.restore();
	}
}

/** A cursor drawing as SVG: click effects, then the sprite, in a group turned like its layer. */
export function videoCursorSvg(d: VideoCursorDrawing, clip = ''): string {
	const body = d.shapes
		.map((s) => {
			const op = s.opacity < 1 ? ` opacity="${n4(s.opacity)}"` : '';
			if (s.kind === 'path') return `<path d="M${s.points.map(([x, y]) => `${n(x)} ${n(y)}`).join(' L')} Z" fill="${esc(s.fill)}" stroke="${esc(s.stroke)}" stroke-width="${n(s.width)}" stroke-linejoin="round"${op}/>`;
			return `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="${n(s.r)}" fill="${s.fill ? esc(s.fill) : 'none'}"${s.stroke ? ` stroke="${esc(s.stroke)}" stroke-width="${n(s.width)}"` : ''}${op}/>`;
		})
		.join('');
	const turn = d.rotation ? ` transform="rotate(${n(d.rotation)} ${n(d.cx)} ${n(d.cy)})"` : '';
	return `<g data-cursor="${esc(clip)}"${turn}>${body}</g>`;
}

/**
 * Draws a cursor drawing on a canvas in frame pixels at `scale`: the same shapes, in the same
 * order, as `videoCursorSvg`. Needs the context's path methods (left out where it has none).
 */
export function drawVideoCursor(ctx: VideoCanvasContext, d: VideoCursorDrawing, scale = 1): void {
	const p = ctx as VideoCanvasContext & PathContext;
	if (!p.moveTo || !p.lineTo || !p.closePath || !p.fill || !p.stroke) return;
	ctx.save();
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.globalCompositeOperation = 'source-over';
	if ('filter' in ctx) ctx.filter = 'none';
	if (d.rotation) {
		ctx.translate(d.cx, d.cy);
		ctx.rotate((d.rotation * Math.PI) / 180);
		ctx.translate(-d.cx, -d.cy);
	}
	for (const s of d.shapes) {
		ctx.globalAlpha = s.opacity;
		ctx.beginPath();
		if (s.kind === 'path') {
			s.points.forEach(([x, y], i) => (i ? p.lineTo!(x, y) : p.moveTo!(x, y)));
			p.closePath!();
			ctx.fillStyle = s.fill;
			p.fill!();
			ctx.strokeStyle = s.stroke;
			ctx.lineWidth = s.width;
			p.stroke!();
		} else {
			ctx.arc(s.x, s.y, s.r, 0, 2 * Math.PI);
			if (s.fill) {
				ctx.fillStyle = s.fill;
				p.fill!();
			}
			if (s.stroke) {
				ctx.strokeStyle = s.stroke;
				ctx.lineWidth = s.width;
				p.stroke!();
			}
		}
	}
	ctx.restore();
}

/** The project at `time` as SVG. */
export function videoProjectSvg(project: VideoProject, time: number, options: VideoSvgOptions = {}): string {
	return videoFrameToSvg(videoFrameAt(project, time), { fps: project.fps, ...options }, project.assets);
}

/** Several moments in one labelled picture, `columns` a row, each frame scaled to `width` pixels. */
export function videoContactSheetSvg(project: VideoProject, times: readonly number[], options: VideoSvgOptions & { columns?: number; width?: number } = {}): string {
	const columns = options.columns ?? Math.ceil(Math.sqrt(times.length));
	const w = options.width ?? 320;
	const out = videoFrameOutputSize(project);
	const h = (w * out.height) / out.width;
	const label = 18;
	const gap = 8;
	const rows = Math.ceil(times.length / columns);
	const W = columns * w + (columns + 1) * gap;
	const H = rows * (h + label) + (rows + 1) * gap;
	const cells = times.map((t, i) => {
		const x = gap + (i % columns) * (w + gap);
		const y = gap + Math.floor(i / columns) * (h + label + gap);
		const svg = videoProjectSvg(project, t, options).replace(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/, `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"`).replace(/ width="[\d.]+" height="[\d.]+">/, '>');
		return `${svg}<text x="${n(x)}" y="${n(y + h + 14)}" font-family="sans-serif" font-size="12" fill="#0f172a">${(t / 1000).toFixed(2)} s · ${formatVideoTimecode(t, project.fps)}</text>`;
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(W)} ${n(H)}" width="${n(W)}" height="${n(H)}"><rect width="100%" height="100%" fill="#f8fafc"/>${cells.join('')}</svg>`;
}

/** The subset of `CanvasRenderingContext2D` `drawVideoFrame` uses (so tests and workers can pass their own). */
export type VideoCanvasContext = Pick<
	CanvasRenderingContext2D,
	'save' | 'restore' | 'fillRect' | 'drawImage' | 'translate' | 'rotate' | 'beginPath' | 'rect' | 'arc' | 'clip' | 'fillText' | 'measureText' | 'setTransform'
> & { globalAlpha: number; globalCompositeOperation: GlobalCompositeOperation; filter?: string; fillStyle: string | CanvasGradient | CanvasPattern; font: string; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline; strokeStyle: string | CanvasGradient | CanvasPattern; lineWidth: number; strokeRect(x: number, y: number, w: number, h: number): void };

/**
 * An offscreen canvas `drawVideoFrame` draws on: a compound clip's layers before laying them on the
 * frame as one picture, or a LUT-graded layer before running its pixels through the LUT.
 */
export interface VideoScratchCanvas {
	canvas: CanvasImageSource;
	ctx: VideoCanvasContext & Pick<CanvasRenderingContext2D, 'getImageData' | 'putImageData' | 'clearRect'> & Partial<Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'closePath' | 'fill'>>;
}

/**
 * Cuts a scratch canvas's picture to a mask: everything outside the outline (inside, when
 * inverted) is cleared, with a blurred edge for feather. The context must be in frame pixels at
 * `scale` with the layer's rotation applied. False when the context cannot draw paths.
 */
function applyVideoMask(g: VideoScratchCanvas['ctx'], mask: VideoLayerMask, scale: number): boolean {
	if (!g.moveTo || !g.lineTo || !g.closePath || !g.fill || mask.points.length < 3) return false;
	g.globalAlpha = 1;
	g.globalCompositeOperation = mask.inverted ? 'destination-out' : 'destination-in';
	g.filter = mask.feather > 0 ? `blur(${Math.max(0.5, (mask.feather * scale) / 2)}px)` : 'none';
	g.fillStyle = '#000000';
	g.beginPath();
	mask.points.forEach(([x, y], i) => (i ? g.lineTo!(x, y) : g.moveTo!(x, y)));
	g.closePath();
	g.fill();
	return true;
}

export interface VideoDrawOptions {
	/** Puts an SVG filter (white balance) in the page, so the canvas's `filter: url(#id)` finds it. */
	defineSvgFilter?: (id: string, markup: string) => void;
	/** The loaded table of a grade's LUT `src`, or nothing while it loads (the layer is drawn without it). */
	lutFor?: (src: string) => VideoLut | null | undefined;
	/**
	 * An offscreen canvas of the given canvas-pixel size, for compound clips and LUT layers; `slot`
	 * numbers the ones in use at once (a compound inside a compound needs its own), so return the
	 * same canvas for the same slot and a different one for each slot. Without it LUTs are left out
	 * and a compound's layers are drawn straight onto the frame, without its opacity, blend and grade.
	 */
	scratch?: (width: number, height: number, slot: number) => VideoScratchCanvas | null;
	/** A frame style's background image (`frame.background` `{ type: "image", src }`) once loaded; until then the background is black. */
	imageFor?: (src: string) => CanvasImageSource | null | undefined;
	/**
	 * Provider effects (clip effects, effect clips, effect transitions) come from this engine's
	 * cache. A picture not rendered yet is requested and the layer drawn without its effects
	 * meanwhile (`onEffectWaiting` is called); without an engine or a provider, clips draw without
	 * their effects, effect clips as placeholders and effect transitions as crossfades. Needs
	 * `scratch` to read the pictures effects start from.
	 */
	effects?: VideoEffectsEngine | null;
	/** Called when the frame waits for an effect picture still rendering. */
	onEffectWaiting?: () => void;
}

/** What a draw found missing, so effect inputs are only sent when they are whole. */
interface DrawState {
	/** Media pictures that were not ready. */
	missing: number;
	/** Effect pictures still rendering. */
	waiting: number;
}

/** Draws one layer's picture (clip shapes, grade filter, rotation and content), without its opacity or blend. */
function paintVideoLayer(ctx: VideoCanvasContext, frame: VideoFrame, layer: VideoLayer, sourceFor: (layer: VideoLayer) => CanvasImageSource | null, options: VideoDrawOptions, scale = 1) {
	const { rect } = layer;
	if (layer.iris) {
		ctx.beginPath();
		ctx.arc(frame.width / 2, frame.height / 2, videoIrisRadius(frame, layer.iris.progress), 0, 2 * Math.PI);
		ctx.clip();
	}
	if (layer.grade) {
		const defs = videoGradeSvgDefs(layer.grade);
		if (options.defineSvgFilter) for (const d of defs) options.defineSvgFilter(d.id, d.markup);
		const css = videoGradeCssFilter(layer.grade);
		ctx.filter = options.defineSvgFilter ? css || 'none' : css.replace(/\s*url\([^)]*\)/g, '').trim() || 'none';
	}
	if (layer.rotation) {
		ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
		ctx.rotate((layer.rotation * Math.PI) / 180);
		ctx.translate(-(rect.x + rect.width / 2), -(rect.y + rect.height / 2));
	}
	if (layer.wipe) {
		const r = videoWipeRect(rect, layer.wipe);
		ctx.beginPath();
		ctx.rect(r.x, r.y, r.width, r.height);
		ctx.clip();
	}
	if (layer.type === 'color') {
		ctx.fillStyle = layer.color ?? '#000000';
		ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
	} else if (layer.type === 'text' && layer.text?.words) {
		// A caption revealed word by word (#557): each word placed on its own, faded by its entrance.
		const t = layer.text;
		ctx.font = `${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
		const at = videoTextWordPlacement(rect, t, (l) => ctx.measureText(l).width);
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		if (at.box) {
			ctx.fillStyle = t.background!;
			ctx.fillRect(at.box.x, at.box.y, at.box.width, at.box.height);
		}
		ctx.fillStyle = t.color;
		const alpha = ctx.globalAlpha;
		for (const w of at.words) {
			ctx.globalAlpha = alpha * w.opacity;
			ctx.fillText(w.text, w.x, w.y);
		}
		ctx.globalAlpha = alpha;
	} else if (layer.type === 'text' && layer.text) {
		const t = layer.text;
		ctx.font = `${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
		const at = videoTextPlacement(rect, t, (l) => ctx.measureText(l).width);
		ctx.textAlign = at.align;
		ctx.textBaseline = 'middle';
		if (at.box) {
			ctx.fillStyle = t.background!;
			ctx.fillRect(at.box.x, at.box.y, at.box.width, at.box.height);
		}
		ctx.fillStyle = t.color;
		at.lines.forEach((l) => ctx.fillText(l.text, at.x, l.y));
	} else {
		const source = sourceFor(layer);
		if (source) ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height);
		else {
			ctx.fillStyle = '#334155';
			ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
			ctx.strokeStyle = '#94a3b8';
			ctx.lineWidth = 2;
			ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
			if (layer.generator) {
				const label = `Effect: ${layer.generator.name ?? layer.generator.effect}`;
				ctx.font = `600 ${Math.max(12, Math.min(rect.height / 10, rect.width / Math.max(8, label.length * 0.6)))}px sans-serif`;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillStyle = '#e2e8f0';
				ctx.fillText(label, rect.x + rect.width / 2, rect.y + rect.height / 2);
			}
		}
		// Region masks (#561) inside the picture, so they turn, grade, mask and fade with it.
		if (layer.regions?.length) paintVideoRegions(ctx, layer, source, scale, options);
	}
}

/**
 * Draws a frame on a 2D canvas scaled by `scale` (canvas pixels per frame pixel). `sourceFor`
 * returns what to draw for a media layer (a `<video>` seeked to `layer.sourceTime`, an `<img>`,
 * an `ImageBitmap`…) or `null` for a placeholder box. Grades become the context's `filter`; white
 * balance there refers to an SVG filter, which `options.defineSvgFilter` is given to put in the page
 * (without it, white balance is left out of the canvas). A grade's LUT needs `options.lutFor` and
 * `options.scratch`: the layer is drawn on the scratch canvas, its pixels run through the LUT, and
 * the result is laid on the frame with the layer's opacity and blend. A compound clip's layers are
 * drawn on a scratch canvas of their own (transparent), which is then drawn like a picture.
 */
export function drawVideoFrame(ctx: VideoCanvasContext, frame: VideoFrame, sourceFor: (layer: VideoLayer) => CanvasImageSource | null, scale = 1, options: VideoDrawOptions = {}): void {
	if (frame.style) return drawStyledVideoFrame(ctx, frame, frame.style, sourceFor, scale, options);
	ctx.save();
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.globalAlpha = 1;
	ctx.fillStyle = frame.background;
	ctx.fillRect(0, 0, frame.width, frame.height);
	const state: DrawState = { missing: 0, waiting: 0 };
	const counted = (layer: VideoLayer) => {
		const source = sourceFor(layer);
		if (!source && layer.type === 'media') state.missing++;
		return source;
	};
	drawVideoLayers(ctx, frame, frame.layers, counted, scale, options, 0, state);
	ctx.restore();
}

/** A layer without what is applied after its picture: placed at its rect with nothing else. */
const unplaced = (layer: VideoLayer): VideoLayer => {
	const { rotation: _r, wipe: _w, iris: _i, luma: _lu, grade: _g, blend: _b, effects: _e, transitionEffect: _t, ...rest } = layer;
	return { ...rest, opacity: 1, rotation: 0 };
};

const readPixels = (s: VideoScratchCanvas, width: number, height: number): EffectPixels => {
	const img = s.ctx.getImageData(0, 0, width, height);
	return { width, height, data: img.data };
};

type PathContext = Partial<Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'arcTo' | 'closePath' | 'fill' | 'stroke' | 'createLinearGradient'>>;

/** A rounded rect as the current path (a plain rect where the context cannot draw arcs). */
function roundedRectPath(ctx: VideoCanvasContext, x: number, y: number, w: number, h: number, r: number) {
	const p = ctx as VideoCanvasContext & PathContext;
	ctx.beginPath();
	if (r <= 0 || !p.moveTo || !p.arcTo || !p.closePath) return ctx.rect(x, y, w, h);
	p.moveTo(x + r, y);
	p.arcTo(x + w, y, x + w, y + h, r);
	p.arcTo(x + w, y + h, x, y + h, r);
	p.arcTo(x, y + h, x, y, r);
	p.arcTo(x, y, x + w, y, r);
	p.closePath();
}

/**
 * A frame with a frame style: the background, the shadow, then the composition drawn on a scratch
 * canvas (`options.scratch`, slot 9000) at the content rect's resolution and laid in its rounded
 * rect, then the inset border. Without a scratch canvas the content rect is filled with the
 * project's background instead of the picture.
 */
function drawStyledVideoFrame(ctx: VideoCanvasContext, frame: VideoFrame, style: VideoResolvedFrameStyle, sourceFor: (layer: VideoLayer) => CanvasImageSource | null, scale: number, options: VideoDrawOptions) {
	const p = ctx as VideoCanvasContext & PathContext;
	const { content: c, cornerRadius: r } = style;
	ctx.save();
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = 'source-over';
	// Background.
	const bg = style.background;
	if (bg.type === 'gradient' && p.createLinearGradient) {
		const e = videoGradientEnds(bg.angle);
		const g = p.createLinearGradient(e.x1 * style.width, e.y1 * style.height, e.x2 * style.width, e.y2 * style.height);
		g.addColorStop(0, bg.from);
		g.addColorStop(1, bg.to);
		ctx.fillStyle = g;
	} else ctx.fillStyle = bg.type === 'color' ? bg.color : bg.type === 'gradient' ? bg.from : '#000000';
	ctx.fillRect(0, 0, style.width, style.height);
	if (bg.type === 'image') {
		const img = options.imageFor?.(bg.src);
		if (img) {
			const iw = (img as { width?: number }).width || style.width;
			const ih = (img as { height?: number }).height || style.height;
			const k = Math.max(style.width / iw, style.height / ih);
			if (bg.blur > 0 && 'filter' in ctx) ctx.filter = `blur(${(bg.blur / 2) * scale}px)`;
			ctx.drawImage(img, (style.width - iw * k) / 2, (style.height - ih * k) / 2, iw * k, ih * k);
			if ('filter' in ctx) ctx.filter = 'none';
		}
	}
	// Shadow: the rounded rect, offset and blurred.
	if (style.shadow && p.fill) {
		const s = style.shadow;
		ctx.save();
		ctx.globalAlpha = s.opacity;
		ctx.fillStyle = s.color;
		if (s.blur > 0 && 'filter' in ctx) ctx.filter = `blur(${(s.blur / 2) * scale}px)`;
		roundedRectPath(ctx, c.x + s.dx, c.y + s.dy, c.width, c.height, r);
		p.fill();
		ctx.restore();
	}
	// The picture.
	const k = c.width / frame.width;
	const cw = Math.max(1, Math.round(c.width * scale));
	const ch = Math.max(1, Math.round(c.height * scale));
	const scratch = options.scratch?.(cw, ch, 9000);
	ctx.save();
	roundedRectPath(ctx, c.x, c.y, c.width, c.height, r);
	ctx.clip();
	if (scratch) {
		const { style: _s, ...plain } = frame;
		scratch.ctx.save();
		scratch.ctx.setTransform(1, 0, 0, 1, 0, 0);
		scratch.ctx.clearRect(0, 0, cw, ch);
		scratch.ctx.restore();
		drawVideoFrame(scratch.ctx, plain, sourceFor, scale * k, options);
		ctx.drawImage(scratch.canvas, 0, 0, cw, ch, c.x, c.y, c.width, c.height);
	} else {
		ctx.fillStyle = frame.background;
		ctx.fillRect(c.x, c.y, c.width, c.height);
	}
	ctx.restore();
	// Inset border.
	if (style.inset && p.stroke) {
		const w = style.inset.width;
		ctx.strokeStyle = style.inset.color;
		ctx.lineWidth = w;
		roundedRectPath(ctx, c.x + w / 2, c.y + w / 2, c.width - w, c.height - w, Math.max(0, r - w / 2));
		p.stroke();
	}
	ctx.restore();
}

/** Clears a scratch canvas and readies it for drawing in frame pixels at `scale`, shifted by (dx, dy) canvas pixels. */
function begin(s: VideoScratchCanvas, width: number, height: number, scale: number, dx = 0, dy = 0) {
	const g = s.ctx;
	g.save();
	g.setTransform(1, 0, 0, 1, 0, 0);
	g.clearRect(0, 0, width, height);
	g.setTransform(scale, 0, 0, scale, dx, dy);
	g.globalAlpha = 1;
	g.globalCompositeOperation = 'source-over';
	return g;
}

/**
 * A layer's picture after its clip effects (or an effect clip's picture), the size it is placed at
 * on the canvas; `null` when there is none yet (the layer is then drawn without its effects).
 */
function effectPicture(frame: VideoFrame, layer: VideoLayer, source: (layer: VideoLayer) => CanvasImageSource | null, scale: number, options: VideoDrawOptions, depth: number, state: DrawState): CanvasImageSource | null {
	const engine = options.effects;
	if (!engine?.available) return null;
	const { rect } = layer;
	const w = Math.max(1, Math.round(rect.width * scale));
	const h = Math.max(1, Math.round(rect.height * scale));
	const key = videoEffectLayerKey(layer, w, h);
	const hit = engine.get(key);
	if (hit !== undefined || engine.failure(key)) return hit ?? null;
	let job: VideoEffectJob;
	if (layer.generator) job = { kind: 'generator', width: w, height: h, ...layer.generator, effects: layer.effects ?? [] };
	else {
		const s = options.scratch?.(w, h, 1000 + 4 * depth);
		if (!s) return null;
		const missing = state.missing;
		const g = begin(s, w, h, scale, -rect.x * scale, -rect.y * scale);
		const bare = unplaced(layer);
		paintVideoLayer(g, frame, bare, (l) => source(l === bare ? layer : l), options, scale);
		g.restore();
		// Only whole pictures go to the provider: a frame still loading would be cached wrong.
		if (state.missing !== missing) return null;
		job = { kind: 'stack', input: readPixels(s, w, h), effects: layer.effects ?? [] };
	}
	if (engine.request(key, job)) {
		state.waiting++;
		options.onEffectWaiting?.();
	}
	return null;
}

/** Draws an effect transition's rendered picture over the frame; false when it is not there (yet). */
function drawEffectTransition(ctx: VideoCanvasContext, frame: VideoFrame, layer: VideoLayer, sourceFor: (layer: VideoLayer) => CanvasImageSource | null, scale: number, options: VideoDrawOptions, depth: number, state: DrawState): boolean {
	const engine = options.effects;
	const t = layer.transitionEffect!;
	if (!engine?.available) return false;
	const cw = Math.max(1, Math.round(frame.width * scale));
	const ch = Math.max(1, Math.round(frame.height * scale));
	const key = videoEffectLayerKey(layer, cw, ch);
	const hit = engine.get(key);
	if (hit) {
		ctx.save();
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = 'source-over';
		ctx.drawImage(hit, 0, 0, cw, ch);
		ctx.restore();
		return true;
	}
	if (hit === null || engine.failure(key) || engine.isPending(key)) {
		if (engine.isPending(key)) {
			state.waiting++;
			options.onEffectWaiting?.();
		}
		return false;
	}
	const a = options.scratch?.(cw, ch, 1000 + 4 * depth + 1);
	const b = options.scratch?.(cw, ch, 1000 + 4 * depth + 2);
	if (!a || !b) return false;
	const before = { ...state };
	const ga = begin(a, cw, ch, scale);
	drawVideoLayers(ga, frame, t.from ? [t.from] : [], sourceFor, scale, options, depth + 1, state);
	ga.restore();
	const { transitionEffect: _t, ...incoming } = layer;
	const gb = begin(b, cw, ch, scale);
	drawVideoLayers(gb, frame, [incoming], sourceFor, scale, options, depth + 1, state);
	gb.restore();
	if (state.missing !== before.missing || state.waiting !== before.waiting) return false;
	const job: VideoEffectJob = { kind: 'transition', effect: t.effect, values: t.values, progress: t.progress, time: t.time, from: readPixels(a, cw, ch), to: readPixels(b, cw, ch) };
	if (engine.request(key, job)) {
		state.waiting++;
		options.onEffectWaiting?.();
	}
	return false;
}

/**
 * Draws a layer with motion blur (#560): each copy (`videoMotionBlurCopies`) drawn on its own on a
 * scratch canvas (slot 5000 + 2 × depth + 1), added into another (slot 5000 + 2 × depth) at 1/n
 * (`lighter`), so the copies average with exact weights, edges included; the average is then laid
 * on the frame with the layer's opacity and blend. False without the scratch canvases.
 */
function drawMotionBlurred(ctx: VideoCanvasContext, frame: VideoFrame, layer: VideoLayer, sourceFor: (layer: VideoLayer) => CanvasImageSource | null, scale: number, options: VideoDrawOptions, depth: number, state: DrawState): boolean {
	const cw = Math.max(1, Math.round(frame.width * scale));
	const ch = Math.max(1, Math.round(frame.height * scale));
	const sum = options.scratch?.(cw, ch, 5000 + 2 * depth);
	const one = options.scratch?.(cw, ch, 5000 + 2 * depth + 1);
	if (!sum || !one) return false;
	const copies = videoMotionBlurCopies(layer);
	// The copies show their layer's picture: the moment of source does not change across the shutter.
	const source = (l: VideoLayer) => sourceFor(copies.includes(l) ? layer : l);
	const g = begin(sum, cw, ch, 1);
	for (const copy of copies) {
		const o = begin(one, cw, ch, scale);
		drawVideoLayers(o, frame, [copy], source, scale, options, depth, state);
		o.restore();
		g.globalAlpha = 1 / copies.length;
		g.globalCompositeOperation = 'lighter';
		g.drawImage(one.canvas, 0, 0, cw, ch);
	}
	g.restore();
	ctx.save();
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.globalAlpha = layer.opacity;
	ctx.globalCompositeOperation = layer.blend && layer.blend !== 'normal' ? (layer.blend === 'add' ? 'lighter' : layer.blend) : 'source-over';
	ctx.drawImage(sum.canvas, 0, 0, cw, ch);
	ctx.restore();
	return true;
}

const lumaImageCache = new Map<string, Uint8Array>();

/** An image luma map's grey bytes on the map's grid, drawn through a scratch canvas once it has loaded (null until then). */
function lumaImageGrid(src: string, width: number, height: number, options: VideoDrawOptions, slot: number): Uint8Array | null {
	const key = `${width}x${height}|${src}`;
	const hit = lumaImageCache.get(key);
	if (hit) return hit;
	const image = options.imageFor?.(src);
	const t = image ? options.scratch?.(width, height, slot) : null;
	if (!image || !t) return null;
	try {
		const g = begin(t, width, height, 1);
		g.drawImage(image, 0, 0, width, height);
		g.restore();
		const values = videoLumaImageValues(t.ctx.getImageData(0, 0, width, height).data, width * height);
		if (lumaImageCache.size >= 16) lumaImageCache.delete(lumaImageCache.keys().next().value!);
		lumaImageCache.set(key, values);
		return values;
	} catch {
		// A picture from another origin cannot be read: the transition is drawn as a crossfade.
		return null;
	}
}

/**
 * Cuts a scratch canvas's picture to a luma-map mask (#654): the mask is worked out on the map's
 * grid (`videoLumaMask`) on a small scratch canvas (slot 7000 + depth) and stretched over the
 * frame with `destination-in`, smoothing as the SVG's stretched map does. False when there is no
 * map yet (an image still loading) or no canvas to work it out on.
 */
function applyVideoLuma(s: VideoScratchCanvas['ctx'], frame: VideoFrame, l: VideoLayerLuma, cw: number, ch: number, options: VideoDrawOptions, depth: number): boolean {
	const grid = videoLumaGridSize(frame.width, frame.height);
	const slot = 7000 + depth;
	const values = l.luma.map === 'image' ? (l.src ? lumaImageGrid(l.src, grid.width, grid.height, options, slot) : null) : videoLumaMapGrid(l.luma, frame.width, frame.height);
	const m = values ? options.scratch?.(grid.width, grid.height, slot) : null;
	if (!values || !m) return false;
	const mask = videoLumaMask(values, l.progress, l.luma, l.part);
	const img = m.ctx.getImageData(0, 0, grid.width, grid.height);
	for (let k = 0; k < mask.length; k++) {
		img.data[4 * k] = 0;
		img.data[4 * k + 1] = 0;
		img.data[4 * k + 2] = 0;
		img.data[4 * k + 3] = mask[k];
	}
	m.ctx.putImageData(img, 0, 0);
	s.save();
	s.setTransform(1, 0, 0, 1, 0, 0);
	s.globalAlpha = 1;
	s.filter = 'none';
	s.globalCompositeOperation = 'destination-in';
	s.drawImage(m.canvas, 0, 0, grid.width, grid.height, 0, 0, cw, ch);
	s.restore();
	return true;
}

/** Draws layers back to front; `depth` is how many compounds they are inside (it picks the scratch slots). */
function drawVideoLayers(ctx: VideoCanvasContext, frame: VideoFrame, layers: readonly VideoLayer[], sourceFor: (layer: VideoLayer) => CanvasImageSource | null, scale: number, options: VideoDrawOptions, depth: number, state: DrawState): void {
	const cw = Math.max(1, Math.round(frame.width * scale));
	const ch = Math.max(1, Math.round(frame.height * scale));
	for (const original of layers) {
		let layer = original;
		if (layer.transitionEffect) {
			// Drawn by the provider, or as a crossfade until (or unless) it can be.
			if (!drawEffectTransition(ctx, frame, layer, sourceFor, scale, options, depth, state)) drawVideoLayers(ctx, frame, videoLayersWithoutTransitionEffects([layer]), sourceFor, scale, options, depth, state);
			continue;
		}
		if (layer.motionBlur) {
			if (drawMotionBlurred(ctx, frame, layer, sourceFor, scale, options, depth, state)) {
				const cursor = videoCursorDrawing(layer);
				if (cursor) drawVideoCursor(ctx, cursor, scale);
				continue;
			}
			// Without scratch canvases to average on, the picture is drawn once, sharp.
			const { motionBlur: _m, ...still } = layer;
			layer = still;
		}
		let source = sourceFor;
		if (layer.layers) {
			const group = options.scratch?.(cw, ch, 2 * depth);
			if (!group) {
				drawVideoLayers(ctx, frame, layer.layers, sourceFor, scale, options, depth + 1, state);
				continue;
			}
			const g = group.ctx;
			g.save();
			g.setTransform(1, 0, 0, 1, 0, 0);
			g.clearRect(0, 0, cw, ch);
			g.setTransform(scale, 0, 0, scale, 0, 0);
			g.globalAlpha = 1;
			g.globalCompositeOperation = 'source-over';
			drawVideoLayers(g, frame, layer.layers, sourceFor, scale, options, depth + 1, state);
			g.restore();
			const self = layer;
			source = (l) => (l === self ? group.canvas : sourceFor(l));
		}
		if (layer.effects?.length || layer.generator) {
			const picture = effectPicture(frame, layer, source, scale, options, depth, state);
			if (picture) {
				// The processed picture is drawn like media, with the layer's placement, grade and blend.
				const { layers: _l, text: _t, color: _c, generator: _g, effects: _e, regions: _r, ...rest } = layer;
				const drawn: VideoLayer = { ...rest, type: 'media' };
				layer = drawn;
				source = (l) => (l === drawn ? picture : sourceFor(l));
			}
		}
		const setting = layer.grade?.lut;
		const lut = setting ? options.lutFor?.(setting.src) : null;
		const scratch = lut || layer.mask || layer.luma ? options.scratch?.(cw, ch, 2 * depth + 1) : null;
		// A luma-map layer with nothing to mask on crossfades (the border is left out).
		let fade = layer.luma && !scratch ? videoLumaFallbackOpacity(layer.luma) : 1;
		if (fade <= 0) continue;
		ctx.save();
		ctx.setTransform(scale, 0, 0, scale, 0, 0);
		if (scratch) {
			const s = scratch.ctx;
			s.save();
			s.setTransform(1, 0, 0, 1, 0, 0);
			s.clearRect(0, 0, cw, ch);
			s.setTransform(scale, 0, 0, scale, 0, 0);
			s.globalAlpha = 1;
			s.globalCompositeOperation = 'source-over';
			paintVideoLayer(s, frame, layer, source, options, scale);
			s.restore();
			if (lut) {
				const img = s.getImageData(0, 0, cw, ch);
				applyVideoLutToPixels(lut, img.data, setting!.strength ?? 1, setting!.preserveSkinTones ?? 0);
				s.putImageData(img, 0, 0);
			}
			if (layer.mask) {
				s.save();
				s.setTransform(scale, 0, 0, scale, 0, 0);
				const { rect } = layer;
				if (layer.rotation) {
					s.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
					s.rotate((layer.rotation * Math.PI) / 180);
					s.translate(-(rect.x + rect.width / 2), -(rect.y + rect.height / 2));
				}
				applyVideoMask(s, layer.mask, scale);
				s.restore();
			}
			if (layer.luma && !applyVideoLuma(s, frame, layer.luma, cw, ch, options, depth)) fade = videoLumaFallbackOpacity(layer.luma);
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.globalAlpha = layer.opacity * fade;
			if (layer.blend && layer.blend !== 'normal') ctx.globalCompositeOperation = layer.blend === 'add' ? 'lighter' : layer.blend;
			ctx.drawImage(scratch.canvas, 0, 0, cw, ch);
		} else {
			ctx.globalAlpha = layer.opacity * fade;
			if (layer.blend && layer.blend !== 'normal') ctx.globalCompositeOperation = layer.blend === 'add' ? 'lighter' : layer.blend;
			paintVideoLayer(ctx, frame, layer, source, options, scale);
		}
		ctx.restore();
		// The cursor (#558) over the picture: placed and turned with it, not graded, masked or clipped.
		const cursor = videoCursorDrawing(layer);
		if (cursor) drawVideoCursor(ctx, cursor, scale);
	}
}

export interface VideoExactFrameOptions extends VideoDrawOptions {
	/** Canvas pixels per frame pixel (default 1). */
	scale?: number;
	/** Most draws before giving up on effects still rendering (default 8; nested effects take one each). */
	maxPasses?: number;
}

export interface VideoExactFrame {
	/** The frame drawn (at the start of the frame `time` falls in). */
	frame: VideoFrame;
	/** False when a media picture was missing or an effect never arrived. */
	complete: boolean;
	/** Effect renders that failed for this frame (their layers were drawn without them). */
	failures: Error[];
}

/**
 * Draws the frame `time` falls in with every provider effect rendered: frame-exact, the same
 * drawing as the preview, for exports and agents. `sourceFor` must return ready pictures (decode
 * the media first: `videoFrameRequestsAt` lists what a frame needs). Draws, waits for the effect
 * pictures it asked for, and draws again until none is missing.
 */
export async function renderVideoFrameExact(
	ctx: VideoCanvasContext,
	project: VideoProject,
	time: number,
	sourceFor: (layer: VideoLayer) => CanvasImageSource | null,
	options: VideoExactFrameOptions = {}
): Promise<VideoExactFrame> {
	const frame = videoFrameAt(project, videoEffectFrameTime(time, project.fps));
	const engine = options.effects;
	const before = new Set(engine?.failuresList().map((f) => f.error) ?? []);
	let complete = false;
	for (let pass = 0; pass < (options.maxPasses ?? 8); pass++) {
		let waiting = 0;
		let missing = 0;
		drawVideoFrame(
			ctx,
			frame,
			(layer) => {
				if (layer.type === 'effect') return null;
				const s = sourceFor(layer);
				if (!s) missing++;
				return s;
			},
			options.scale ?? 1,
			{
				...options,
				onEffectWaiting: () => {
					waiting++;
					options.onEffectWaiting?.();
				}
			}
		);
		if (!waiting) {
			complete = missing === 0;
			break;
		}
		await engine!.idle();
	}
	const failures = (engine?.failuresList() ?? []).map((f) => f.error).filter((e) => !before.has(e));
	return { frame, complete: complete && !failures.length, failures };
}
