/**
 * Pattern paints (#568): a fill or stroke that repeats a symbol's art in a grid, brick or hex
 * tiling, scaled, rotated and offset, clipped to the shape. The motif is a symbol, so editing the
 * symbol updates every pattern that uses it.
 *
 * A pattern draws as the existing pattern paint server (`VectorSvgPatternDef`): the motif's art
 * flattened to filled outlines (strokes outlined, gradients as their first colour) and repeated
 * over the area the shape paints. Every renderer and exporter that draws mesh and conic paints
 * draws patterns the same way, with no seams under rotation or brick and hex offsets.
 *
 * Patterns carry the symbol's art resolved (`art`), like instances, so they can draw one node at a
 * time; storage leaves it out.
 */

import { applyMatrix, invertMatrix, multiplyMatrices, rotateMatrix, scaleMatrix } from '../geom/affine.js';
import type { AffineMatrix } from '../geom/types.js';
import { bezierPathBounds, bezierPathToSvg, transformBezierPath, type BezierPath } from '../canvas/pathops/bezier.js';
import { parseVectorColor, patternAttrs, isVectorGradient, type VectorSvgPatternDef } from './gradient.js';
import { vectorPathWorldBezier } from './geometry.js';
import { vectorPaintLayerNodes } from './paintLayers.js';
import { vectorStrokeOutlinePath } from './stroke.js';
import type { VectorBounds, VectorNode, VectorPaint, VectorPathNode } from './types.js';

export type VectorPatternTile = 'grid' | 'brick' | 'hex';
export const VECTOR_PATTERN_TILES: readonly VectorPatternTile[] = ['grid', 'brick', 'hex'];

/** A pattern paint: symbol `symbolId`'s art repeated over the shape. */
export interface VectorPattern {
	type: 'pattern';
	symbolId: string;
	/** `grid` (default), `brick` (every other row shifted by `offset`) or `hex` (rows ¾ of a cell apart, every other one shifted half a cell). */
	tile?: VectorPatternTile;
	/** Cell size in the symbol's space; absent: the symbol art's box ("size tile to art"). */
	width?: number;
	height?: number;
	/** Extra gap between cells across and down, symbol units (default 0; negative overlaps). */
	spacingX?: number;
	spacingY?: number;
	/** Brick tiles: how far every other row shifts, as a fraction of the cell width (default 0.5). */
	offset?: number;
	/** Size of the motif on the shape (default 1). */
	scale?: number;
	/** Rotation of the whole pattern, degrees clockwise (default 0). */
	angle?: number;
	/** Where a cell's origin (the symbol's registration point) sits, in the shape's own space (default 0, 0). */
	x?: number;
	y?: number;
	/** The symbol's art, resolved by the editor; not stored. */
	art?: VectorNode[];
}

/** Copies drawn per pattern at most; past it the pattern is cut short. */
export const VECTOR_PATTERN_MAX_CELLS = 4000;

export function isVectorPattern(paint: VectorPaint | undefined): paint is VectorPattern {
	return !!paint && typeof paint === 'object' && (paint as { type?: string }).type === 'pattern';
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** A pattern paint from untrusted input, or null. Values are clamped to workable ranges. */
export function sanitizeVectorPattern(input: unknown): VectorPattern | null {
	if (!input || typeof input !== 'object') return null;
	const o = input as Record<string, unknown>;
	if (o.type !== 'pattern' || typeof o.symbolId !== 'string' || !o.symbolId) return null;
	const out: VectorPattern = { type: 'pattern', symbolId: o.symbolId };
	if (o.tile === 'brick' || o.tile === 'hex') out.tile = o.tile;
	for (const key of ['width', 'height'] as const) if (num(o[key], 0) > 0) out[key] = Math.min(num(o[key], 0), 1e5);
	for (const key of ['spacingX', 'spacingY', 'x', 'y'] as const) if (num(o[key], 0) !== 0) out[key] = Math.max(-1e5, Math.min(1e5, num(o[key], 0)));
	if (o.offset !== undefined && num(o.offset, 0.5) !== 0.5) out.offset = Math.max(0, Math.min(1, num(o.offset, 0.5)));
	if (num(o.scale, 1) > 0 && num(o.scale, 1) !== 1) out.scale = Math.max(0.01, Math.min(100, num(o.scale, 1)));
	if (num(o.angle, 0) !== 0) out.angle = ((num(o.angle, 0) % 360) + 360) % 360;
	return out;
}

/** The pattern without its resolved art (for storage and comparison). */
export function stripVectorPatternArt(p: VectorPattern): VectorPattern {
	if (!p.art) return p;
	const { art: _a, ...rest } = p;
	return rest;
}

/** The pattern's placement: symbol space → the shape's own space. */
export function vectorPatternMatrix(p: VectorPattern): AffineMatrix {
	let m: AffineMatrix = scaleMatrix(p.scale ?? 1, p.scale ?? 1);
	if (p.angle) m = multiplyMatrices(m, rotateMatrix(p.angle));
	return multiplyMatrices(m, [1, 0, 0, 1, p.x ?? 0, p.y ?? 0]);
}

/** The cell step across and down in symbol space, from the art's box. */
export function vectorPatternCell(p: VectorPattern, artBox: VectorBounds | null): { width: number; height: number } {
	const w = (p.width ?? artBox?.width ?? 0) + (p.spacingX ?? 0);
	const h = (p.height ?? artBox?.height ?? 0) + (p.spacingY ?? 0);
	return { width: Math.max(w, 1e-3), height: Math.max(h, 1e-3) };
}

/**
 * Where each copy of the motif goes to cover `area` (the shape's own space): one symbol → shape
 * matrix per cell, row by row. `artBox` is the art's box in symbol space; copies whose art cannot
 * reach the area are left out. At most `VECTOR_PATTERN_MAX_CELLS` copies.
 */
export function vectorPatternCells(p: VectorPattern, artBox: VectorBounds | null, area: VectorBounds): AffineMatrix[] {
	if (!artBox) return [];
	const placement = vectorPatternMatrix(p);
	const inverse = invertMatrix(placement);
	const corners = [
		{ x: area.x, y: area.y },
		{ x: area.x + area.width, y: area.y },
		{ x: area.x, y: area.y + area.height },
		{ x: area.x + area.width, y: area.y + area.height }
	].map((c) => applyMatrix(inverse, c));
	const minX = Math.min(...corners.map((c) => c.x));
	const maxX = Math.max(...corners.map((c) => c.x));
	const minY = Math.min(...corners.map((c) => c.y));
	const maxY = Math.max(...corners.map((c) => c.y));
	const { width: w, height: h } = vectorPatternCell(p, artBox);
	const tile = p.tile ?? 'grid';
	const rowStep = tile === 'hex' ? h * 0.75 : h;
	const shift = tile === 'brick' ? (p.offset ?? 0.5) * w : tile === 'hex' ? w / 2 : 0;
	// A copy at (cx, cy) covers its art box moved there; keep it if that meets the area.
	const j0 = Math.ceil((minY - (artBox.y + artBox.height)) / rowStep);
	const j1 = Math.floor((maxY - artBox.y) / rowStep);
	const out: AffineMatrix[] = [];
	for (let j = j0; j <= j1; j++) {
		const dx = (((j % 2) + 2) % 2) * shift;
		const i0 = Math.ceil((minX - (artBox.x + artBox.width) - dx) / w);
		const i1 = Math.floor((maxX - artBox.x - dx) / w);
		for (let i = i0; i <= i1; i++) {
			if (out.length >= VECTOR_PATTERN_MAX_CELLS) return out;
			out.push(multiplyMatrices([1, 0, 0, 1, i * w + dx, j * rowStep], placement));
		}
	}
	return out;
}

/** One filled outline of the motif, in symbol space. */
export interface VectorPatternShape {
	path: BezierPath;
	/** CSS colour, with its opacity. */
	color: string;
}

const toCss = (c: [number, number, number, number]) => {
	const [r, g, b, a] = c.map((v, i) => (i < 3 ? Math.round(Math.max(0, Math.min(1, v)) * 255) : Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000));
	return a >= 1 ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}` : `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** A paint as one colour: itself, a gradient's first stop, a mesh or freeform's first colour; null for none and patterns. */
function flatColor(paint: VectorPaint | undefined, opacity: number): string | null {
	let color: string | null = null;
	let alpha = opacity;
	if (typeof paint === 'string') color = paint;
	else if (isVectorGradient(paint)) {
		const stop = paint.stops[0];
		color = stop?.color ?? null;
		alpha *= stop?.opacity ?? 1;
	} else if (paint && typeof paint === 'object') {
		const o = paint as { type?: string; colors?: string[]; points?: { color: string; opacity?: number }[] };
		if (o.type === 'mesh') color = o.colors?.[0] ?? null;
		else if (o.type === 'freeform') {
			color = o.points?.[0]?.color ?? null;
			alpha *= o.points?.[0]?.opacity ?? 1;
		}
	}
	if (!color || color === 'none' || color === 'transparent') return null;
	const rgba = parseVectorColor(color);
	if (!rgba) return null;
	const out: [number, number, number, number] = [rgba[0], rgba[1], rgba[2], rgba[3] * alpha];
	return out[3] > 0 ? toCss(out) : null;
}

/**
 * The motif's art as filled outlines in symbol space, bottom to top: each visible path's fill
 * layers, then its strokes outlined, in flat colour. Groups and nested instances pass their
 * placement and opacity on. Text and nested patterns are left out.
 */
export function vectorPatternShapes(art: readonly VectorNode[]): VectorPatternShape[] {
	const out: VectorPatternShape[] = [];
	const walk = (nodes: readonly VectorNode[], parent: AffineMatrix, opacity: number, depth: number) => {
		if (depth > 16) return;
		for (const node of nodes) {
			if (node.visible === false) continue;
			const m = node.transform ? multiplyMatrices(node.transform, parent) : parent;
			const alpha = opacity * (node.opacity ?? 1);
			if (alpha <= 0) continue;
			if (node.type === 'group') walk(node.children, m, alpha, depth + 1);
			else if (node.type === 'instance') walk(node.art ?? [], m, alpha, depth + 1);
			else if (node.type === 'path') addPath(node, parent, alpha);
		}
	};
	const addPath = (node: VectorPathNode, parent: AffineMatrix, alpha: number) => {
		// The outline as drawn (corners and path effects applied), placed in symbol space.
		const outline = vectorPathWorldBezier(node, parent);
		for (const l of vectorPaintLayerNodes(node)) {
			if (!l.drawn) continue;
			const paint = l.layer.paint as VectorPaint;
			if (isVectorPattern(paint)) continue;
			const color = flatColor(paint, alpha * (l.layer.opacity ?? 1));
			if (!color) continue;
			out.push({ path: l.kind === 'fill' ? outline : vectorStrokeOutlinePath(outline, l.node), color });
		}
	};
	walk(art, [1, 0, 0, 1, 0, 0], 1, 0);
	return out;
}

/** The box of the motif's outlines in symbol space, or null when it draws nothing. */
export function vectorPatternArtBox(shapes: readonly VectorPatternShape[]): VectorBounds | null {
	let box: VectorBounds | null = null;
	for (const s of shapes) {
		const b = bezierPathBounds(s.path);
		if (!b) continue;
		const next = { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
		if (!box) box = next;
		else {
			const x = Math.min(box.x, next.x);
			const y = Math.min(box.y, next.y);
			box = { x, y, width: Math.max(box.x + box.width, next.x + next.width) - x, height: Math.max(box.y + box.height, next.y + next.height) - y };
		}
	}
	return box;
}

const shapesCache = new WeakMap<readonly VectorNode[], { shapes: VectorPatternShape[]; box: VectorBounds | null }>();

function motifOf(art: readonly VectorNode[]) {
	let hit = shapesCache.get(art);
	if (!hit) {
		const shapes = vectorPatternShapes(art);
		hit = { shapes, box: vectorPatternArtBox(shapes) };
		shapesCache.set(art, hit);
	}
	return hit;
}

/**
 * The pattern as a paint server over `area` (the shape's own space): the motif's outlines,
 * one tile per outline per copy, all in the painted element's user space. Reference it as
 * `url(#id)`. A pattern without art (a missing symbol) paints nothing.
 */
export function vectorPatternSvgDef(p: VectorPattern, id: string, area: VectorBounds, precision = 3): VectorSvgPatternDef {
	const tiles: { d: string; fill: string }[] = [];
	if (p.art?.length) {
		const { shapes, box } = motifOf(p.art);
		for (const cell of vectorPatternCells(p, box, area)) {
			for (const s of shapes) tiles.push({ d: bezierPathToSvg(transformBezierPath(s.path, cell), { precision }), fill: s.color });
		}
	}
	return { id, type: 'pattern', attrs: patternAttrs(area), gradients: [], tiles };
}

/** The pattern's copies over `area` as symbol → shape matrices (for expanding it into instances). */
export function vectorPatternPlacements(p: VectorPattern, area: VectorBounds): AffineMatrix[] {
	if (!p.art?.length) return [];
	return vectorPatternCells(p, motifOf(p.art).box, area);
}

/** Maps a pattern's placement through `m` (shape space moved, scaled or rotated). Skew is not kept. */
export function transformVectorPattern(p: VectorPattern, m: AffineMatrix): VectorPattern {
	const origin = applyMatrix(m, { x: p.x ?? 0, y: p.y ?? 0 });
	const ux = { x: m[0], y: m[1] };
	const k = Math.hypot(ux.x, ux.y);
	const turn = (Math.atan2(ux.y, ux.x) * 180) / Math.PI;
	const next: VectorPattern = { ...p, x: origin.x, y: origin.y };
	const scale = (p.scale ?? 1) * k;
	if (Math.abs(scale - 1) > 1e-9) next.scale = scale;
	else delete next.scale;
	const angle = ((((p.angle ?? 0) + turn) % 360) + 360) % 360;
	if (angle > 1e-9 && Math.abs(angle - 360) > 1e-9) next.angle = angle;
	else delete next.angle;
	return next;
}

/** Ids of the symbols the patterns in `paints` use. */
export function vectorPatternSymbolIds(paints: Iterable<VectorPaint | undefined>): Set<string> {
	const out = new Set<string>();
	for (const p of paints) if (isVectorPattern(p)) out.add(p.symbolId);
	return out;
}

