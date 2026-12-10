/**
 * Vector path geometry: anchors and handles to Bézier paths and back, bounds, hit-testing,
 * affine transforms, segment splitting, anchor-type conversion and shape factories.
 */
import { isVectorGradient, transformVectorPaint } from './gradient.js';
import { isVectorShadedPaint } from './shading.js';
import { isVectorPattern } from './pattern.js';
import { transformVectorSymmetry } from './symmetry.js';
import type { Point } from '../canvas/types.js';
import {
	bezierPathBounds,
	bezierPathToSvg,
	transformBezierPath,
	distanceToBezierPath,
	pointInBezierPath,
	segmentNearest,
	segmentPoint,
	splitSegment,
	toBezierPath,
	type AffineMatrix,
	type BezierPath,
	type BezierPathInput
} from '../canvas/pathops/bezier.js';
import {
	IDENTITY_MATRIX,
	applyMatrix,
	applyMatrixLinear,
	decomposeRigid,
	invertMatrix,
	isIdentityMatrix,
	matrixRotation,
	multiplyMatrices,
	rotateMatrix,
	scaleMatrix,
	translateMatrix
} from '../geom/affine.js';
import { expandVectorCorners, setSubpathCorners } from './corners.js';
import { hitTestVectorStroke, vectorStrokeOutlinePath } from './stroke.js';
import { mirrorWidthProfile } from './width.js';
import { hitTestVectorPaintStack } from './paintLayers.js';
import { expandVectorAppearance, hasOwnVectorAppearance, transformVectorEffects, vectorAppearanceOutline, vectorAppearanceShapes } from './appearance.js';
import { isVectorMaskActive, isVectorMaskGroup, vectorMaskContains } from './mask.js';
import { bakeVectorTextGeometry } from './text.js';
import { vectorNodesNear } from './spatial.js';
import { transformVectorImage, vectorImageContains, vectorImageRectPath } from './image.js';
import { isVectorFrame, vectorFrameChildMatrix, vectorFrameContains, vectorFrameRectPath, type VectorFrameGroup } from './frames.js';
import type {
	VectorAnchor,
	VectorAnchorType,
	VectorCornerKind,
	VectorBounds,
	VectorDocument,
	VectorGroupNode,
	VectorNode,
	VectorPaint,
	VectorPathNode,
	VectorSubpath,
	VectorWidthPoint,
	Vec2,
	VectorTextNode
} from './types.js';

export type { AffineMatrix };

const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export const cloneAnchor = (a: VectorAnchor): VectorAnchor => ({
	x: a.x,
	y: a.y,
	...(a.in ? { in: { x: a.in.x, y: a.in.y } } : {}),
	...(a.out ? { out: { x: a.out.x, y: a.out.y } } : {}),
	...(a.type && a.type !== 'corner' ? { type: a.type } : {}),
	...(a.corner ? { corner: { ...a.corner } } : {}),
	...(a.id ? { id: a.id } : {})
});

export const cloneSubpath = (s: VectorSubpath): VectorSubpath => ({ anchors: s.anchors.map(cloneAnchor), closed: s.closed });

/** A deep copy of a node (ids kept). */
export function cloneVectorNode<T extends VectorNode>(node: T): T {
	return JSON.parse(JSON.stringify(node)) as T;
}

export function cloneVectorDocument(doc: VectorDocument): VectorDocument {
	return JSON.parse(JSON.stringify(doc)) as VectorDocument;
}

/** True when the paint draws something (not `null`, `'none'`, `'transparent'` or empty). */
export function hasPaint(paint: VectorPaint | undefined): boolean {
	if (paint === undefined || paint === null) return false;
	if (typeof paint === 'string') {
		const p = paint.trim().toLowerCase();
		return p !== '' && p !== 'none' && p !== 'transparent';
	}
	return true;
}

const handleOf = (a: VectorAnchor, side: 'in' | 'out'): Vec2 => a[side] ?? { x: a.x, y: a.y };
const isOnAnchor = (a: VectorAnchor, h: Vec2 | null | undefined) => !h || (Math.abs(h.x - a.x) < EPS && Math.abs(h.y - a.y) < EPS);

// ---------------------------------------------------------------------------
// Anchors ↔ Bézier
// ---------------------------------------------------------------------------

/** Number of segments of a subpath (a closed one has a segment from the last anchor back to the first). */
export function subpathSegmentCount(sp: VectorSubpath): number {
	const n = sp.anchors.length;
	if (n < 2) return 0;
	return sp.closed ? n : n - 1;
}

/** Control points of segment `i` of a subpath: 2 for a line, 4 for a cubic. */
export function subpathSegment(sp: VectorSubpath, i: number): Point[] {
	const a = sp.anchors[i];
	const b = sp.anchors[(i + 1) % sp.anchors.length];
	if (isOnAnchor(a, a.out) && isOnAnchor(b, b.in)) return [[a.x, a.y], [b.x, b.y]];
	const c1 = handleOf(a, 'out');
	const c2 = handleOf(b, 'in');
	return [[a.x, a.y], [c1.x, c1.y], [c2.x, c2.y], [b.x, b.y]];
}

/**
 * Absolute `M` / `L` / `C` / `Z` commands of subpaths, with live corners cut
 * (`expandVectorCorners`). Pass `{ corners: false }` for the stored anchors as they are.
 */
export function subpathsToBezier(subpaths: readonly VectorSubpath[], options: { corners?: boolean } = {}): BezierPath {
	const out: BezierPath = [];
	for (const sp of options.corners === false ? subpaths : expandVectorCorners(subpaths)) {
		if (sp.anchors.length === 0) continue;
		const first = sp.anchors[0];
		out.push({ type: 'M', x: first.x, y: first.y });
		const count = subpathSegmentCount(sp);
		for (let i = 0; i < count; i++) {
			const seg = subpathSegment(sp, i);
			if (sp.closed && i === count - 1 && seg.length === 2) break; // `Z` draws the closing line.
			if (seg.length === 2) out.push({ type: 'L', x: seg[1][0], y: seg[1][1] });
			else out.push({ type: 'C', x1: seg[1][0], y1: seg[1][1], x2: seg[2][0], y2: seg[2][1], x: seg[3][0], y: seg[3][1] });
		}
		if (sp.closed) out.push({ type: 'Z' });
	}
	return out;
}

/** The node's outline as Bézier commands, as drawn (path effects applied); an image's box. Groups have none. */
export function vectorNodeToBezier(node: VectorNode): BezierPath {
	if (node.type === 'image') return subpathsToBezier(vectorImageRectPath(node));
	return node.type === 'path' ? vectorAppearanceOutline(node) : [];
}

/** SVG path data (`d`) of a path node or subpaths. */
export function vectorPathData(input: VectorPathNode | readonly VectorSubpath[], precision = 3): string {
	const subpaths = Array.isArray(input) ? (input as readonly VectorSubpath[]) : (input as VectorPathNode).subpaths;
	return bezierPathToSvg(subpathsToBezier(subpaths), { precision });
}

/** Infers the anchor type from its handles. */
export function inferAnchorType(a: VectorAnchor): VectorAnchorType {
	if (isOnAnchor(a, a.in) || isOnAnchor(a, a.out)) return 'corner';
	const ix = a.in!.x - a.x;
	const iy = a.in!.y - a.y;
	const ox = a.out!.x - a.x;
	const oy = a.out!.y - a.y;
	const li = Math.hypot(ix, iy);
	const lo = Math.hypot(ox, oy);
	const cross = (ix * oy - iy * ox) / (li * lo);
	const dot = (ix * ox + iy * oy) / (li * lo);
	if (Math.abs(cross) > 1e-3 || dot > 0) return 'corner';
	return Math.abs(li - lo) <= 1e-3 * Math.max(li, lo) ? 'symmetric' : 'smooth';
}

/**
 * Converts SVG path data or Bézier commands to editable subpaths. Quadratics become cubics,
 * arcs become cubics, a closing anchor that repeats the first one is merged into it, and
 * each anchor's type is inferred from its handles.
 */
export function bezierToSubpaths(input: BezierPathInput): VectorSubpath[] {
	const path = toBezierPath(input);
	const out: VectorSubpath[] = [];
	let current: VectorSubpath | null = null;
	const last = () => current!.anchors[current!.anchors.length - 1];
	for (const cmd of path) {
		switch (cmd.type) {
			case 'M':
				current = { anchors: [{ x: cmd.x, y: cmd.y }], closed: false };
				out.push(current);
				break;
			case 'L':
				current!.anchors.push({ x: cmd.x, y: cmd.y });
				break;
			case 'Q': {
				const p0 = last();
				p0.out = { x: p0.x + (2 / 3) * (cmd.x1 - p0.x), y: p0.y + (2 / 3) * (cmd.y1 - p0.y) };
				current!.anchors.push({ x: cmd.x, y: cmd.y, in: { x: cmd.x + (2 / 3) * (cmd.x1 - cmd.x), y: cmd.y + (2 / 3) * (cmd.y1 - cmd.y) } });
				break;
			}
			case 'C':
				last().out = { x: cmd.x1, y: cmd.y1 };
				current!.anchors.push({ x: cmd.x, y: cmd.y, in: { x: cmd.x2, y: cmd.y2 } });
				break;
			case 'Z': {
				if (!current) break;
				current.closed = true;
				const anchors = current.anchors;
				if (anchors.length > 1) {
					const first = anchors[0];
					const end = anchors[anchors.length - 1];
					if (Math.abs(end.x - first.x) < 1e-7 && Math.abs(end.y - first.y) < 1e-7) {
						// `in` before `out`, as on every other anchor, so the saved anchor reopens unchanged (#850).
						if (end.in) anchors[0] = { x: first.x, y: first.y, in: end.in, ...(first.out ? { out: first.out } : {}) };
						anchors.pop();
					}
				}
				current = null;
				break;
			}
		}
	}
	for (const sp of out) {
		for (const a of sp.anchors) {
			if (isOnAnchor(a, a.in)) delete a.in;
			if (isOnAnchor(a, a.out)) delete a.out;
			const type = inferAnchorType(a);
			if (type !== 'corner') a.type = type;
		}
	}
	return out.filter((sp) => sp.anchors.length > 0);
}

// ---------------------------------------------------------------------------
// Tree helpers
// ---------------------------------------------------------------------------

/** Calls `fn` for every node, depth first, parents before children. */
export function walkVectorNodes(nodes: readonly VectorNode[], fn: (node: VectorNode, parent: VectorGroupNode | null, depth: number) => void): void {
	const visit = (list: readonly VectorNode[], parent: VectorGroupNode | null, depth: number) => {
		for (const node of list) {
			fn(node, parent, depth);
			if (node.type === 'group') visit(node.children, node, depth + 1);
		}
	};
	visit(nodes, null, 0);
}

/** Finds a node by id anywhere in the tree. */
export function findVectorNode(nodes: readonly VectorNode[], id: string): VectorNode | undefined {
	for (const node of nodes) {
		if (node.id === id) return node;
		if (node.type === 'group') {
			const found = findVectorNode(node.children, id);
			if (found) return found;
		}
	}
	return undefined;
}

/** The list that contains node `id` (the root list or a group's children) and its index there. */
export function locateVectorNode(nodes: VectorNode[], id: string): { list: VectorNode[]; index: number; parent: VectorGroupNode | null } | null {
	const search = (list: VectorNode[], parent: VectorGroupNode | null): ReturnType<typeof locateVectorNode> => {
		for (let i = 0; i < list.length; i++) {
			const node = list[i];
			if (node.id === id) return { list, index: i, parent };
			if (node.type === 'group') {
				const found = search(node.children, node);
				if (found) return found;
			}
		}
		return null;
	};
	return search(nodes, null);
}

/** Every node that paints with fills and strokes in the subtree: paths and text. */
export function collectPaintedNodes(node: VectorNode): Array<VectorPathNode | VectorTextNode> {
	const out: Array<VectorPathNode | VectorTextNode> = [];
	walkVectorNodes([node], (n) => {
		if (n.type === 'path' || n.type === 'text') out.push(n);
	});
	return out;
}

/** Every path node in the subtree (a path node itself, or a group's descendants). */
export function collectPathNodes(node: VectorNode): VectorPathNode[] {
	if (node.type === 'path') return [node];
	if (node.type !== 'group') return [];
	const out: VectorPathNode[] = [];
	walkVectorNodes(node.children, (n) => {
		if (n.type === 'path') out.push(n);
	});
	return out;
}

// ---------------------------------------------------------------------------
// Bounds
// ---------------------------------------------------------------------------

/** The node's local → parent matrix (identity when it has no `transform`). */
export function nodeMatrix(node: VectorNode): AffineMatrix {
	return node.transform ?? IDENTITY_MATRIX;
}

/**
 * A path node's outline in the space `parent` maps to (default: its parent's space), as drawn:
 * live corners cut and path effects applied (`{ effects: false }`: the stored path only).
 */
export function vectorPathWorldBezier(node: VectorPathNode, parent: AffineMatrix = IDENTITY_MATRIX, options: { effects?: boolean } = {}): BezierPath {
	const m = multiplyMatrices(nodeMatrix(node), parent);
	const path = options.effects === false || !hasOwnVectorAppearance(node) ? subpathsToBezier(node.subpaths) : vectorAppearanceOutline(node);
	return isIdentityMatrix(m) ? path : transformBezierPath(path, m);
}

/**
 * Geometric bounds of a node (stroke width not included) in the space `parent` maps to —
 * by default the node's parent space, which for top-level nodes is the document. Null when
 * the node has no points. A mask group is bounded by its masked result.
 */
export function vectorNodeBounds(node: VectorNode, parent: AffineMatrix = IDENTITY_MATRIX): VectorBounds | null {
	// A frame is bounded by its rectangle (and its children too when it does not clip them).
	if (isVectorFrame(node)) {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		const rect = bezierPathBounds(transformBezierPath(subpathsToBezier(vectorFrameRectPath(node.frame)), m))!;
		const box = { x: rect.minX, y: rect.minY, width: rect.maxX - rect.minX, height: rect.maxY - rect.minY };
		return node.frame.clip === false ? unionBounds([box, ...node.children.map((c) => vectorNodeBounds(c, m))]) : box;
	}
	if (isVectorMaskActive(node)) {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		const b = bezierPathBounds(vectorAppearanceShapes(node).flatMap((s) => (isIdentityMatrix(m) ? s.path : transformBezierPath(s.path, m))));
		return b ? { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY } : null;
	}
	node = expandVectorAppearance(node);
	if (node.type === 'group') {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		return unionBounds(node.children.map((c) => vectorNodeBounds(c, m)));
	}
	const b = bezierPathBounds(node.type === 'image' ? transformBezierPath(subpathsToBezier(vectorImageRectPath(node)), multiplyMatrices(nodeMatrix(node), parent)) : vectorPathWorldBezier(node, parent));
	if (!b) return null;
	return { x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
}

/** The smallest box around all non-null boxes, or null. */
export function unionBounds(list: readonly (VectorBounds | null | undefined)[]): VectorBounds | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const b of list) {
		if (!b) continue;
		minX = Math.min(minX, b.x);
		minY = Math.min(minY, b.y);
		maxX = Math.max(maxX, b.x + b.width);
		maxY = Math.max(maxY, b.y + b.height);
	}
	if (minX === Infinity) return null;
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** True when two boxes overlap (touching counts). */
export function boundsIntersect(a: VectorBounds, b: VectorBounds): boolean {
	return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/** A box from two corners in any order. */
export function boundsFromPoints(a: Vec2, b: Vec2): VectorBounds {
	return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

// ---------------------------------------------------------------------------
// Hit-testing
// ---------------------------------------------------------------------------

/** Options of `hitTestVectorNode`. */
export interface VectorHitTestOptions {
	/**
	 * Live groups (live booleans or groups with effects) hit by their children as stored rather
	 * than by what they draw: the groups being edited.
	 */
	entered?: ReadonlySet<string>;
}

/**
 * Whether `p` hits a node as drawn (path effects and live booleans applied): inside its fill
 * (when it has one), on its stroke (its alignment and arrowheads respected) or within
 * `tolerance` of either. A group is hit when any visible child is; a mask group when a child
 * above the mask is, where the mask lets it through. An entered mask group is hit by its children
 * as stored, the mask by its outline when it clips.
 */
export function hitTestVectorNode(node: VectorNode, p: Vec2, tolerance = 0, parent: AffineMatrix = IDENTITY_MATRIX, options: VectorHitTestOptions = {}): boolean {
	if (node.visible === false) return false;
	// A frame is hit anywhere in its rectangle (filled or not), and by children it lets show outside it.
	if (isVectorFrame(node)) {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		if (vectorFrameContains(node.frame, applyMatrix(invertMatrix(m), p), tolerance)) return true;
		return node.frame.clip === false && node.children.some((c) => hitTestVectorNode(c, p, tolerance, m, options));
	}
	if (isVectorMaskGroup(node)) {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		const entered = !!options.entered?.has(node.id);
		if (!entered && isVectorMaskActive(node) && !vectorMaskContains(node, applyMatrix(invertMatrix(m), p), tolerance)) return false;
		// With effects, the contents hit as drawn (unless entered).
		const shown = !entered && hasOwnVectorAppearance(node) ? (expandVectorAppearance(node) as VectorGroupNode).children : node.children;
		for (let i = shown.length - 1; i >= 1; i--) if (hitTestVectorNode(shown[i], p, tolerance, m, options)) return true;
		return entered && hitTestVectorMaskSource(node, p, tolerance, m, options);
	}
	// An image is hit anywhere in its box (transparent pixels included).
	if (node.type === 'image') return vectorImageContains(node, p, tolerance, parent);
	// Plain groups recurse as stored, so an entered live group deeper down still hits by its children.
	if (!(node.type === 'group' && (!hasOwnVectorAppearance(node) || options.entered?.has(node.id)))) node = expandVectorAppearance(node);
	if (node.type === 'group') {
		const m = multiplyMatrices(nodeMatrix(node), parent);
		return node.children.some((c) => hitTestVectorNode(c, p, tolerance, m, options));
	}
	if (node.type === 'image') return vectorImageContains(node, p, tolerance, parent);
	const path = vectorPathWorldBezier(node, parent);
	if (path.length === 0) return false;
	// Every drawn fill and stroke layer counts (hidden layers don't).
	return hitTestVectorPaintStack(node, path, p, tolerance);
}

/** Whether `p` hits an entered mask group's mask: as drawn for an opacity mask, by its outline (any paint) for a clip. */
function hitTestVectorMaskSource(group: VectorGroupNode, p: Vec2, tolerance: number, m: AffineMatrix, options: VectorHitTestOptions): boolean {
	const source = group.children[0];
	if (source.visible === false) return false;
	if (group.mask?.type !== 'clip') return hitTestVectorNode(source, p, tolerance, m, options);
	const paths = collectPathNodes(source).filter((n) => n.visible !== false);
	const pt: [number, number] = [p.x, p.y];
	return paths.some((n) => {
		const world = vectorParentMatrix([source], n.id);
		const path = vectorPathWorldBezier(n, multiplyMatrices(world ?? IDENTITY_MATRIX, m));
		return pointInBezierPath(path, pt, n.fillRule ?? 'nonzero') || distanceToBezierPath(path, pt) <= tolerance;
	});
}

/**
 * The area a path node's stroke paints (alignment, caps, joins, dashes and arrowheads
 * included), as a filled path in the space `parent` maps to. Empty without a stroke.
 */
export function vectorStrokeOutline(node: VectorPathNode, parent: AffineMatrix = IDENTITY_MATRIX): BezierPath {
	if (!hasPaint(node.stroke) || !((node.strokeWidth ?? 1) > 0)) return [];
	return vectorStrokeOutlinePath(vectorPathWorldBezier(node, parent), node);
}

/** The topmost node hit by `p` (skipping hidden and locked ones), or null. */
export function hitTestVectorNodes(nodes: readonly VectorNode[], p: Vec2, tolerance = 0, options: VectorHitTestOptions = {}): VectorNode | null {
	// Large documents: only the nodes whose paint box reaches the point (the same tests then run).
	const candidates = vectorNodesNear(nodes, { x: p.x, y: p.y, width: 0, height: 0 }, tolerance);
	for (let k = candidates.length - 1; k >= 0; k--) {
		const node = nodes[candidates[k]];
		if (node.visible === false || node.locked) continue;
		if (hitTestVectorNode(node, p, tolerance, IDENTITY_MATRIX, options)) return node;
	}
	return null;
}

export interface NearestSegment {
	subpath: number;
	segment: number;
	/** Curve parameter 0–1 on the segment. */
	t: number;
	point: Vec2;
	distance: number;
}

/** The closest point on any segment of a path node (`p` and the result are in the node's own space). */
export function nearestSegment(node: VectorPathNode, p: Vec2): NearestSegment | null {
	let best: NearestSegment | null = null;
	node.subpaths.forEach((sp, s) => {
		const count = subpathSegmentCount(sp);
		for (let i = 0; i < count; i++) {
			const seg = subpathSegment(sp, i);
			const hit = segmentNearest(seg, [p.x, p.y]);
			if (!best || hit.distance < best.distance) {
				const pt = segmentPoint(seg, hit.t);
				best = { subpath: s, segment: i, t: hit.t, point: { x: pt[0], y: pt[1] }, distance: hit.distance };
			}
		}
	});
	return best;
}

// ---------------------------------------------------------------------------
// Affine transforms
// ---------------------------------------------------------------------------

// The matrix maths is shared with the image editor (`src/geom/affine.ts`).
export {
	IDENTITY_MATRIX,
	multiplyMatrices,
	translateMatrix,
	scaleMatrix,
	rotateMatrix,
	applyMatrix,
	isIdentityMatrix,
	invertMatrix,
	applyMatrixLinear,
	matrixRotation,
	decomposeRigid
};

function mapAnchor(a: VectorAnchor, m: AffineMatrix): VectorAnchor {
	const p = applyMatrix(m, a);
	const next: VectorAnchor = { x: p.x, y: p.y };
	if (a.in) next.in = applyMatrix(m, a.in);
	if (a.out) next.out = applyMatrix(m, a.out);
	if (a.type) next.type = a.type;
	if (a.corner) next.corner = { ...a.corner };
	if (a.id) next.id = a.id;
	return next;
}

/** Every anchor and handle mapped through `m` (the node's own `transform` is untouched). */
function bakeIntoGeometry<T extends VectorNode>(node: T, m: AffineMatrix): T {
	if (isIdentityMatrix(m)) return node;
	if (node.effects?.length) node = { ...node, effects: transformVectorEffects(node.effects, m, node) } as T;
	if (isVectorFrame(node)) return bakeFrame(node, m) as unknown as T;
	if (node.type === 'group') {
		const group = node as VectorGroupNode;
		const children = group.children.map((c) => transformVectorNode(c, m));
		// A symmetry's centre and axes live in the group's space too.
		const sym = group.symmetry ? { symmetry: transformVectorSymmetry(group.symmetry, m) } : {};
		// A blend's replaced spine lives in the group's space too.
		const spine = group.blend?.spine;
		if (!spine) return { ...group, ...sym, children } as T;
		const moved = { closed: spine.closed, anchors: spine.anchors.map((a) => mapAnchor(a, m)) };
		return { ...group, children, blend: { ...group.blend, spine: moved } } as T;
	}
	// Text: its frame maps and its font sizes scale (`bakeVectorTextGeometry`); paints as for paths.
	const path = (node.type === 'text' ? bakeVectorTextGeometry(node as VectorTextNode, m) : node) as VectorPathNode;
	// A mirror swaps the sides of a variable-width stroke (the path still runs the same way).
	const flips = m[0] * m[3] - m[1] * m[2] < 0;
	const mirrored = flips && path.strokeWidthProfile?.length;
	// Each layer of a stack: its gradient moves with the geometry, its profile mirrors.
	const layer = <L extends { paint: VectorPaint; strokeWidthProfile?: VectorWidthPoint[] | null }>(l: L): L => ({
		...l,
		...(isVectorGradient(l.paint) || isVectorShadedPaint(l.paint) || isVectorPattern(l.paint) ? { paint: transformVectorPaint(l.paint, m) } : {}),
		...(flips && l.strokeWidthProfile?.length ? { strokeWidthProfile: mirrorWidthProfile(l.strokeWidthProfile) } : {})
	});
	return {
		...path,
		...(mirrored ? { strokeWidthProfile: mirrorWidthProfile(path.strokeWidthProfile!) } : {}),
		// Gradients in the node's own space move with its geometry.
		...(isVectorGradient(path.fill) || isVectorShadedPaint(path.fill) || isVectorPattern(path.fill) ? { fill: transformVectorPaint(path.fill, m) } : {}),
		...(isVectorGradient(path.stroke) || isVectorShadedPaint(path.stroke) || isVectorPattern(path.stroke) ? { stroke: transformVectorPaint(path.stroke, m) } : {}),
		...(Array.isArray(path.fills) ? { fills: path.fills.map(layer) } : {}),
		...(Array.isArray(path.strokes) ? { strokes: path.strokes.map(layer) } : {}),
		...(path.type === 'path'
			? {
					subpaths: path.subpaths.map((sp) => ({
						closed: sp.closed,
						anchors: sp.anchors.map((a) => mapAnchor(a, m))
					}))
				}
			: {})
	} as T;
}

/**
 * A frame resized by `m` (in its own space): its rectangle maps through `m` and its children follow
 * their `resizing` constraints (`vectorFrameChildMatrix`). Text keeps its font size: area text
 * takes the new box, point and path text move with it. A skew, rotation or mirror scales every
 * child instead (constraints are per axis).
 */
function bakeFrame(node: VectorFrameGroup, m: AffineMatrix): VectorFrameGroup {
	const from = node.frame;
	const r = bezierPathBounds(transformBezierPath(subpathsToBezier(vectorFrameRectPath(from)), m))!;
	const to = { ...from, x: r.minX, y: r.minY, width: r.maxX - r.minX, height: r.maxY - r.minY };
	const axisAligned = Math.abs(m[1]) < 1e-12 && Math.abs(m[2]) < 1e-12 && m[0] > 0 && m[3] > 0;
	if (!axisAligned) return { ...node, frame: to, children: node.children.map((c) => transformVectorNode(c, m)) };
	const children = node.children.map((c): VectorNode => {
		if (c.type === 'text' && !c.transform && c.frame.kind === 'area') {
			const f = c.frame;
			const cm = vectorFrameChildMatrix(c.resizing, { x: f.x, y: f.y, width: f.width, height: f.height }, from, to);
			return { ...c, frame: { ...f, x: cm[0] * f.x + cm[4], y: cm[3] * f.y + cm[5], width: f.width * cm[0], height: f.height * cm[3] } };
		}
		const box = vectorNodeBounds(c);
		if (!box) return transformVectorNode(c, translateMatrix(to.x - from.x, to.y - from.y));
		const cm = vectorFrameChildMatrix(c.resizing, box, from, to);
		if (c.type === 'text') {
			// Point and path text move with their box's centre; their size stays.
			const cx = box.x + box.width / 2;
			const cy = box.y + box.height / 2;
			return transformVectorNode(c, translateMatrix(cm[0] * cx + cm[4] - cx, cm[3] * cy + cm[5] - cy));
		}
		return transformVectorNode(c, cm);
	});
	return { ...node, frame: to, children };
}

/**
 * A copy of the node moved by `m`, given in its parent's space. The node's rotation and
 * translation go to its rigid `transform`; scale and skew are baked into its anchors (or its
 * children), so the result draws exactly as `m` says. Stroke widths are kept.
 */
export function transformVectorNode<T extends VectorNode>(node: T, m: AffineMatrix): T {
	const total = multiplyMatrices(nodeMatrix(node), m);
	// An image bakes a positive scale into its box, and keeps a mirror or skew in its transform.
	if (node.type === 'image') return transformVectorImage(node, m) as T;
	// An instance keeps the whole matrix: its art is drawn through it.
	if (node.type === 'instance') {
		const { transform: _t, ...rest } = node as VectorNode;
		return (isIdentityMatrix(total) ? rest : { ...rest, transform: total }) as T;
	}
	const { rigid, residual } = decomposeRigid(total);
	const { transform: _old, ...rest } = node as VectorNode;
	const baked = bakeIntoGeometry(rest as T, residual);
	return isIdentityMatrix(rigid) ? baked : ({ ...baked, transform: rigid } as T);
}

/** The node's rotation in degrees (from its `transform` and its ancestors' when `parent` is given). */
export function vectorNodeRotation(node: VectorNode, parent: AffineMatrix = IDENTITY_MATRIX): number {
	return matrixRotation(multiplyMatrices(nodeMatrix(node), parent));
}

/** The local → document matrix of node `id` (ancestors' transforms included), or null. */
export function vectorWorldMatrix(nodes: readonly VectorNode[], id: string): AffineMatrix | null {
	const search = (list: readonly VectorNode[], parent: AffineMatrix): AffineMatrix | null => {
		for (const n of list) {
			const m = multiplyMatrices(nodeMatrix(n), parent);
			if (n.id === id) return m;
			if (n.type === 'group') {
				const found = search(n.children, m);
				if (found) return found;
			}
		}
		return null;
	};
	return search(nodes, IDENTITY_MATRIX);
}

/** The parent space → document matrix of node `id` (identity for top-level nodes), or null. */
export function vectorParentMatrix(nodes: readonly VectorNode[], id: string): AffineMatrix | null {
	const node = findVectorNode(nodes, id);
	const world = vectorWorldMatrix(nodes, id);
	if (!node || !world) return null;
	return multiplyMatrices(invertMatrix(nodeMatrix(node)), world);
}

// ---------------------------------------------------------------------------
// Anchor editing
// ---------------------------------------------------------------------------

/** Moves an anchor and its handles by (dx, dy). */
export function translateAnchor(a: VectorAnchor, dx: number, dy: number): VectorAnchor {
	const next = cloneAnchor(a);
	next.x += dx;
	next.y += dy;
	if (next.in) next.in = { x: next.in.x + dx, y: next.in.y + dy };
	if (next.out) next.out = { x: next.out.x + dx, y: next.out.y + dy };
	return next;
}

/**
 * Moves one handle to `pos`, keeping the other in line for `smooth` anchors and mirrored for
 * `symmetric` ones. With `breakHandles` the anchor becomes a `corner` and only this handle moves.
 */
export function moveAnchorHandle(a: VectorAnchor, side: 'in' | 'out', pos: Vec2, breakHandles = false): VectorAnchor {
	const next = cloneAnchor(a);
	next[side] = { x: pos.x, y: pos.y };
	const other = side === 'in' ? 'out' : 'in';
	const type = breakHandles ? 'corner' : (a.type ?? 'corner');
	if (breakHandles) delete next.type;
	const dx = pos.x - a.x;
	const dy = pos.y - a.y;
	const len = Math.hypot(dx, dy);
	if (type === 'symmetric') next[other] = { x: a.x - dx, y: a.y - dy };
	else if (type === 'smooth' && len > EPS) {
		const o = a[other];
		const olen = o ? Math.hypot(o.x - a.x, o.y - a.y) : len;
		next[other] = { x: a.x - (dx / len) * olen, y: a.y - (dy / len) * olen };
	}
	if (isOnAnchor(next, next.in)) delete next.in;
	if (isOnAnchor(next, next.out)) delete next.out;
	return next;
}

/**
 * Converts anchor `index` of a subpath. `corner` removes both handles; `smooth` and
 * `symmetric` keep existing handles in line, or add handles a third of the way to the
 * neighbours along the line between them.
 */
export function convertAnchor(sp: VectorSubpath, index: number, type: VectorAnchorType): VectorSubpath {
	const anchors = sp.anchors.map(cloneAnchor);
	const a = anchors[index];
	if (!a) return { anchors, closed: sp.closed };
	if (type === 'corner') {
		delete a.in;
		delete a.out;
		delete a.type;
		return { anchors, closed: sp.closed };
	}
	const n = anchors.length;
	const prev = index > 0 ? anchors[index - 1] : sp.closed ? anchors[n - 1] : null;
	const next = index < n - 1 ? anchors[index + 1] : sp.closed ? anchors[0] : null;
	let dir: Vec2 | null = null;
	let lenIn = 0;
	let lenOut = 0;
	if (!isOnAnchor(a, a.out)) dir = { x: a.out!.x - a.x, y: a.out!.y - a.y };
	else if (!isOnAnchor(a, a.in)) dir = { x: a.x - a.in!.x, y: a.y - a.in!.y };
	else if (prev && next) dir = { x: next.x - prev.x, y: next.y - prev.y };
	else if (next) dir = { x: next.x - a.x, y: next.y - a.y };
	else if (prev) dir = { x: a.x - prev.x, y: a.y - prev.y };
	if (!dir || Math.hypot(dir.x, dir.y) < EPS) return { anchors, closed: sp.closed };
	const dl = Math.hypot(dir.x, dir.y);
	const ux = dir.x / dl;
	const uy = dir.y / dl;
	lenIn = a.in && !isOnAnchor(a, a.in) ? Math.hypot(a.in.x - a.x, a.in.y - a.y) : prev ? Math.hypot(prev.x - a.x, prev.y - a.y) / 3 : 0;
	lenOut = a.out && !isOnAnchor(a, a.out) ? Math.hypot(a.out.x - a.x, a.out.y - a.y) : next ? Math.hypot(next.x - a.x, next.y - a.y) / 3 : 0;
	if (type === 'symmetric') lenIn = lenOut = (lenIn + lenOut) / 2 || Math.max(lenIn, lenOut);
	if (lenIn > EPS) a.in = { x: a.x - ux * lenIn, y: a.y - uy * lenIn };
	if (lenOut > EPS) a.out = { x: a.x + ux * lenOut, y: a.y + uy * lenOut };
	a.type = type;
	return { anchors, closed: sp.closed };
}

/**
 * Inserts an anchor on segment `segment` at parameter `t` without changing the curve's
 * shape (de Casteljau split). Returns the new subpath and the new anchor's index.
 */
export function insertAnchor(sp: VectorSubpath, segment: number, t: number): { subpath: VectorSubpath; index: number } {
	const anchors = sp.anchors.map(cloneAnchor);
	const n = anchors.length;
	const ia = segment;
	const ib = (segment + 1) % n;
	const seg = subpathSegment(sp, segment);
	const [left, right] = splitSegment(seg, t);
	const mid = left[left.length - 1];
	const anchor: VectorAnchor = { x: mid[0], y: mid[1] };
	if (seg.length === 4) {
		anchors[ia].out = { x: left[1][0], y: left[1][1] };
		anchor.in = { x: left[2][0], y: left[2][1] };
		anchor.out = { x: right[1][0], y: right[1][1] };
		anchor.type = 'smooth';
		anchors[ib].in = { x: right[2][0], y: right[2][1] };
		for (const k of [ia, ib]) if (isOnAnchor(anchors[k], anchors[k].in)) delete anchors[k].in;
		for (const k of [ia, ib]) if (isOnAnchor(anchors[k], anchors[k].out)) delete anchors[k].out;
	}
	const index = segment + 1;
	anchors.splice(index, 0, anchor);
	return { subpath: { anchors, closed: sp.closed }, index };
}

/**
 * Removes anchors from a subpath. An open subpath with fewer than 2 anchors left, or a
 * closed one with fewer than 2, is returned with whatever remains (callers drop empty ones).
 */
export function removeAnchors(sp: VectorSubpath, indices: readonly number[]): VectorSubpath {
	const drop = new Set(indices);
	return { anchors: sp.anchors.filter((_, i) => !drop.has(i)).map(cloneAnchor), closed: sp.closed };
}

/** Reverses a subpath's direction (handles swap sides). */
export function reverseSubpath(sp: VectorSubpath): VectorSubpath {
	const anchors = sp.anchors
		.slice()
		.reverse()
		.map((a) => {
			const next: VectorAnchor = { x: a.x, y: a.y };
			if (a.out) next.in = { ...a.out };
			if (a.in) next.out = { ...a.in };
			if (a.type) next.type = a.type;
			if (a.corner) next.corner = { ...a.corner };
			if (a.id) next.id = a.id;
			return next;
		});
	return { anchors, closed: sp.closed };
}

// ---------------------------------------------------------------------------
// Shape factories
// ---------------------------------------------------------------------------

/** Handle length that makes a cubic approximate a quarter circle. */
export const KAPPA = 0.5522847498307936;

/**
 * A rectangle. A `radius` becomes a live corner on each of its four anchors (drawn round, and
 * clamped to half the shorter side, when the path is turned into curves).
 */
export function rectSubpath(b: VectorBounds, radius = 0, kind?: VectorCornerKind): VectorSubpath {
	const { x, y, width: w, height: h } = b;
	const sp: VectorSubpath = { anchors: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], closed: true };
	return radius > 0 ? setSubpathCorners(sp, radius, kind) : sp;
}

/** An ellipse inscribed in a box (four smooth anchors). */
export function ellipseSubpath(b: VectorBounds): VectorSubpath {
	const rx = b.width / 2;
	const ry = b.height / 2;
	const cx = b.x + rx;
	const cy = b.y + ry;
	const kx = rx * KAPPA;
	const ky = ry * KAPPA;
	return {
		closed: true,
		anchors: [
			{ x: cx, y: cy - ry, in: { x: cx - kx, y: cy - ry }, out: { x: cx + kx, y: cy - ry }, type: 'symmetric' },
			{ x: cx + rx, y: cy, in: { x: cx + rx, y: cy - ky }, out: { x: cx + rx, y: cy + ky }, type: 'symmetric' },
			{ x: cx, y: cy + ry, in: { x: cx + kx, y: cy + ry }, out: { x: cx - kx, y: cy + ry }, type: 'symmetric' },
			{ x: cx - rx, y: cy, in: { x: cx - rx, y: cy + ky }, out: { x: cx - rx, y: cy - ky }, type: 'symmetric' }
		]
	};
}

/** A regular polygon inscribed in a box, first vertex at the top. */
export function polygonSubpath(b: VectorBounds, sides = 6): VectorSubpath {
	const n = Math.max(3, Math.round(sides));
	const cx = b.x + b.width / 2;
	const cy = b.y + b.height / 2;
	const anchors: VectorAnchor[] = [];
	for (let i = 0; i < n; i++) {
		const t = -Math.PI / 2 + (i * 2 * Math.PI) / n;
		anchors.push({ x: cx + (Math.cos(t) * b.width) / 2, y: cy + (Math.sin(t) * b.height) / 2 });
	}
	return { anchors, closed: true };
}

/** A star inscribed in a box, first point at the top. `innerRatio` is inner / outer radius. */
export function starSubpath(b: VectorBounds, points = 5, innerRatio = 0.5): VectorSubpath {
	const n = Math.max(3, Math.round(points));
	const cx = b.x + b.width / 2;
	const cy = b.y + b.height / 2;
	const anchors: VectorAnchor[] = [];
	for (let i = 0; i < n * 2; i++) {
		const t = -Math.PI / 2 + (i * Math.PI) / n;
		const r = i % 2 === 0 ? 1 : innerRatio;
		anchors.push({ x: cx + (Math.cos(t) * r * b.width) / 2, y: cy + (Math.sin(t) * r * b.height) / 2 });
	}
	return { anchors, closed: true };
}

/** A straight open line. */
export function lineSubpath(a: Vec2, b: Vec2): VectorSubpath {
	return { anchors: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }], closed: false };
}

/** Rounds every coordinate to `precision` decimals (stable JSON and SVG output). */
export function roundSubpaths(subpaths: readonly VectorSubpath[], precision = 3): VectorSubpath[] {
	const f = 10 ** precision;
	const r = (n: number) => Math.round(n * f) / f;
	const rp = (p: Vec2) => ({ x: r(p.x), y: r(p.y) });
	return subpaths.map((sp) => ({
		closed: sp.closed,
		anchors: sp.anchors.map((a) => ({ ...cloneAnchor(a), x: r(a.x), y: r(a.y), ...(a.in ? { in: rp(a.in) } : {}), ...(a.out ? { out: rp(a.out) } : {}) }))
	}));
}
