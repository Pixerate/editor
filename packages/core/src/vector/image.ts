/**
 * Raster images in a vector drawing (`VectorImageNode`, SVG `<image>`): their box, how a transform
 * moves them, and reading their fields from untrusted data (SVG attributes, agent input).
 */
import { decomposeRigid, invertMatrix, isIdentityMatrix, multiplyMatrices, type AffineMatrix } from '../geom/affine.js';
import type { VectorBounds, VectorImageNode, VectorMatrix, VectorNode, VectorSubpath } from './types.js';

/** True for an image node. */
export function isVectorImage(node: VectorNode | null | undefined): node is VectorImageNode {
	return node?.type === 'image';
}

/** The image's box in its own space. */
export function vectorImageBox(node: Pick<VectorImageNode, 'x' | 'y' | 'width' | 'height'>): VectorBounds {
	return { x: node.x, y: node.y, width: node.width, height: node.height };
}

/** The image's box as one closed subpath in its own space (clockwise from the top left). */
export function vectorImageRectPath(node: Pick<VectorImageNode, 'x' | 'y' | 'width' | 'height'>): VectorSubpath[] {
	const { x, y, width: w, height: h } = node;
	return [{ closed: true, anchors: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }];
}

const ALIGNS = new Set(['xMinYMin', 'xMidYMin', 'xMaxYMin', 'xMinYMid', 'xMidYMid', 'xMaxYMid', 'xMinYMax', 'xMidYMax', 'xMaxYMax']);

/**
 * A `preserveAspectRatio` value in its normal form (`none`, or an alignment with `meet` / `slice`
 * when it is `slice`), or undefined for the default (`xMidYMid meet`) and for values SVG does not
 * define.
 */
export function sanitizeVectorImageAspectRatio(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const parts = value.trim().split(/\s+/).filter(Boolean);
	if (parts[0] === 'defer') parts.shift();
	if (parts.length === 0 || parts.length > 2) return undefined;
	const [align, mode = 'meet'] = parts;
	if (align === 'none') return parts.length === 1 ? 'none' : undefined;
	if (!ALIGNS.has(align) || (mode !== 'meet' && mode !== 'slice')) return undefined;
	if (align === 'xMidYMid' && mode === 'meet') return undefined;
	return mode === 'slice' ? `${align} slice` : align;
}

const EPS = 1e-9;
/** Whole numbers stay whole (rotations and their inverses leave float noise). */
const tidy = (n: number) => {
	const r = Math.round(n);
	return Math.abs(n - r) < 1e-9 ? r : n;
};
const tidyMatrix = (m: AffineMatrix): VectorMatrix => m.map(tidy) as unknown as VectorMatrix;

/**
 * The image moved by `m` (in its parent's space). Rotation and translation go to its rigid
 * `transform` and a positive scale into its box, as for other nodes; a mirror or skew, which a box
 * cannot hold, keeps the whole matrix as its `transform`.
 */
export function transformVectorImage(node: VectorImageNode, m: AffineMatrix): VectorImageNode {
	const own = node.transform ?? ([1, 0, 0, 1, 0, 0] as AffineMatrix);
	const total = multiplyMatrices(own, m);
	const { transform: _t, ...rest } = node;
	const { rigid, residual } = decomposeRigid(total);
	const [a, b, c, d, e, f] = residual;
	if (Math.abs(b) < EPS && Math.abs(c) < EPS && a > EPS && d > EPS) {
		const out: VectorImageNode = { ...rest, x: tidy(a * node.x + e), y: tidy(d * node.y + f), width: tidy(a * node.width), height: tidy(d * node.height) };
		return isIdentityMatrix(rigid) ? out : { ...out, transform: tidyMatrix(rigid) };
	}
	return isIdentityMatrix(total) ? rest : { ...rest, transform: tidyMatrix(total) };
}

/** Whether `p` (in the image's parent space) is inside the image's box, or within `tolerance` of it. */
export function vectorImageContains(node: VectorImageNode, p: { x: number; y: number }, tolerance = 0, parent: AffineMatrix = [1, 0, 0, 1, 0, 0]): boolean {
	const m = multiplyMatrices(node.transform ?? [1, 0, 0, 1, 0, 0], parent);
	const inv = invertMatrix(m);
	const q = { x: inv[0] * p.x + inv[2] * p.y + inv[4], y: inv[1] * p.x + inv[3] * p.y + inv[5] };
	// The tolerance is in the outer space: scale it into the image's own.
	const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
	const t = tolerance / scale;
	return q.x >= node.x - t && q.x <= node.x + node.width + t && q.y >= node.y - t && q.y <= node.y + node.height + t;
}

/**
 * Reads an image node's own fields from untrusted data: `href` a non-empty string, a box of finite
 * numbers with a positive size, `preserveAspectRatio` normalized. Throws an error saying what is wrong.
 */
export function readVectorImageFields(raw: { href?: unknown; x?: unknown; y?: unknown; width?: unknown; height?: unknown; preserveAspectRatio?: unknown }): Pick<VectorImageNode, 'href' | 'x' | 'y' | 'width' | 'height' | 'preserveAspectRatio'> {
	if (typeof raw.href !== 'string' || !raw.href.trim()) throw new Error('href must be a non-empty URL, site path or data: URL.');
	const num = (name: 'x' | 'y' | 'width' | 'height', fallback?: number) => {
		const v = raw[name] ?? fallback;
		if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} must be a finite number.`);
		if ((name === 'width' || name === 'height') && !(v > 0)) throw new Error(`${name} must be greater than 0.`);
		return v;
	};
	const ratio = raw.preserveAspectRatio === undefined ? undefined : sanitizeVectorImageAspectRatio(raw.preserveAspectRatio);
	if (raw.preserveAspectRatio !== undefined && ratio === undefined && !/^\s*(defer\s+)?xMidYMid(\s+meet)?\s*$/.test(String(raw.preserveAspectRatio)))
		throw new Error('preserveAspectRatio must be "none" or an alignment (xMinYMin … xMaxYMax) optionally followed by "meet" or "slice".');
	return { href: raw.href.trim(), x: num('x', 0), y: num('y', 0), width: num('width'), height: num('height'), ...(ratio ? { preserveAspectRatio: ratio } : {}) };
}

/**
 * An image's `href` as listings show it: URLs and paths whole, a `data:` URL as its media type and
 * size (`data:image/png;base64,… (12.3 KB)`), so a listing stays short.
 */
export function vectorImageHrefSummary(href: string): string {
	if (!href.startsWith('data:')) return href;
	const comma = href.indexOf(',');
	const head = comma < 0 ? href.slice(0, 40) : href.slice(0, comma + 1);
	const body = comma < 0 ? 0 : href.length - comma - 1;
	const bytes = head.includes(';base64,') ? Math.floor((body * 3) / 4) : body;
	const size = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
	return `${head}… (${size})`;
}
