import { describe, expect, it } from 'vitest';
import {
	getVectorSceneRenderData,
	hitTestVectorNode,
	parseVectorSvg,
	readVectorImageFields,
	sanitizeVectorImageAspectRatio,
	transformVectorNode,
	vectorDocumentToSvg,
	vectorImageHrefSummary,
	vectorLayerKind,
	vectorNodeBounds,
	VectorEditorController,
	type VectorDocument,
	type VectorGroupNode,
	type VectorImageNode,
	type VectorRenderImage
} from '../src/vector';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const svg = (body: string, attrs = 'width="400" height="300" viewBox="0 0 400 300"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${body}</svg>`;

const only = (doc: VectorDocument) => {
	expect(doc.nodes).toHaveLength(1);
	return doc.nodes[0] as VectorImageNode;
};

describe('vector image nodes: SVG import', () => {
	it('reads href, the box and preserveAspectRatio', () => {
		const node = only(parseVectorSvg(svg('<image id="photo" href="/assets/poster/layer-1.png" x="10" y="20" width="200" height="100" preserveAspectRatio="xMinYMin slice"/>')));
		expect(node).toEqual({ id: 'photo', type: 'image', href: '/assets/poster/layer-1.png', x: 10, y: 20, width: 200, height: 100, preserveAspectRatio: 'xMinYMin slice' });
	});

	it('reads xlink:href and data URLs', () => {
		const node = only(parseVectorSvg(svg(`<image xlink:href="${PNG}" width="40" height="30"/>`)));
		expect(node.href).toBe(PNG);
		expect(node).toMatchObject({ x: 0, y: 0, width: 40, height: 30 });
		expect(node.preserveAspectRatio).toBeUndefined();
	});

	it('keeps absolute URLs as written (entities decoded)', () => {
		const node = only(parseVectorSvg(svg('<image href="https://cdn.example.com/a.png?w=1&amp;h=2" width="1" height="1"/>')));
		expect(node.href).toBe('https://cdn.example.com/a.png?w=1&h=2');
	});

	it('bakes a translation and positive scale into the box', () => {
		const group = parseVectorSvg(svg('<g transform="translate(5 6)"><image href="a.png" x="10" y="10" width="20" height="10" transform="scale(2 3)"/></g>')).nodes[0] as VectorGroupNode;
		const node = group.children[0] as VectorImageNode;
		expect(node).toMatchObject({ x: 25, y: 36, width: 40, height: 30 });
		expect(node.transform).toBeUndefined();
	});

	it('maps the viewBox origin', () => {
		const node = only(parseVectorSvg(svg('<image href="a.png" x="60" y="40" width="10" height="10"/>', 'viewBox="50 30 100 100"')));
		expect(node).toMatchObject({ x: 10, y: 10 });
	});

	it('keeps a rotation in a rigid transform and a mirror or skew in the whole matrix', () => {
		const rotated = only(parseVectorSvg(svg('<image href="a.png" width="20" height="10" transform="rotate(90)"/>')));
		expect(rotated.transform?.map((n) => Math.round(n * 1e9) / 1e9)).toEqual([0, 1, -1, 0, 0, 0]);
		expect(rotated).toMatchObject({ width: 20, height: 10 });
		const mirrored = only(parseVectorSvg(svg('<image href="a.png" width="20" height="10" transform="scale(-1 1)"/>')));
		expect(mirrored.transform).toEqual([-1, 0, 0, 1, 0, 0]);
		const skewed = only(parseVectorSvg(svg('<image href="a.png" width="20" height="10" transform="skewX(30)"/>')));
		expect(skewed.transform?.[2]).toBeCloseTo(Math.tan(Math.PI / 6));
	});

	it('reads opacity, visibility, blend mode and names like other nodes', () => {
		const node = only(parseVectorSvg(svg('<image href="a.png" width="10" height="10" opacity="0.5" display="none" data-name="Backdrop" style="mix-blend-mode:multiply"/>')));
		expect(node).toMatchObject({ name: 'Backdrop', opacity: 0.5, visible: false, blendMode: 'multiply' });
	});

	it('leaves out images without an href or a positive size', () => {
		expect(parseVectorSvg(svg('<image width="10" height="10"/><image href="a.png" height="10"/><image href="a.png" width="0" height="10"/>')).nodes).toEqual([]);
	});

	it('keeps raster layers and editable text of a layered poster in order', () => {
		const doc = parseVectorSvg(
			svg(
				`<image id="bg" href="/assets/p/bg.png" x="0" y="0" width="400" height="300"/><image id="fg" href="${PNG}" x="100" y="50" width="200" height="200"/><text id="title" x="20" y="40" font-size="24" fill="#fff">Hello</text>`
			)
		);
		expect(doc.nodes.map((n) => [n.id, n.type])).toEqual([
			['bg', 'image'],
			['fg', 'image'],
			['title', 'text']
		]);
	});

	it('drops images inside a clip path (they cannot clip) but keeps clipped images', () => {
		const doc = parseVectorSvg(svg('<defs><clipPath id="c"><rect width="50" height="50"/><image href="x.png" width="5" height="5"/></clipPath></defs><image href="a.png" width="100" height="100" clip-path="url(#c)"/>'));
		const group = doc.nodes[0] as VectorGroupNode;
		expect(group.mask?.type).toBe('clip');
		expect(group.children.map((c) => c.type)).toEqual(['path', 'image']);
	});
});

describe('vector image nodes: SVG export and round trip', () => {
	it('writes an <image> with its box, href and placement', () => {
		const doc: VectorDocument = {
			width: 100,
			height: 100,
			nodes: [{ id: 'img', type: 'image', href: '/assets/a&b.png', x: 1, y: 2, width: 30, height: 40, preserveAspectRatio: 'none', opacity: 0.4, transform: [0, 1, -1, 0, 50, 0] }]
		};
		const out = vectorDocumentToSvg(doc);
		expect(out).toContain('<image id="img" transform="matrix(0 1 -1 0 50 0)" opacity="0.4" href="/assets/a&amp;b.png" x="1" y="2" width="30" height="40" preserveAspectRatio="none"/>');
	});

	it.each([
		['a site path', '/assets/poster/layer-2.png'],
		['an absolute URL', 'https://example.com/i.webp?x=1&y=2'],
		['a data URL', PNG]
	])('round-trips %s', (_label, href) => {
		const doc: VectorDocument = {
			width: 400,
			height: 300,
			nodes: [
				{ id: 'a', type: 'image', href, x: 10, y: 20, width: 200, height: 100 },
				{ id: 'b', type: 'image', href, x: 0, y: 0, width: 50, height: 50, preserveAspectRatio: 'xMaxYMid slice', opacity: 0.5, blendMode: 'screen', transform: [0, 1, -1, 0, 100, 100] },
				{ id: 'c', type: 'image', href, x: 0, y: 0, width: 10, height: 10, transform: [-1, 0, 0, 1, 40, 0] }
			]
		};
		const back = parseVectorSvg(vectorDocumentToSvg(doc));
		expect(back.nodes).toEqual(doc.nodes);
		// And again: the export is stable.
		expect(vectorDocumentToSvg(back)).toBe(vectorDocumentToSvg(doc));
	});

	it('round-trips images inside groups and mask groups', () => {
		const doc: VectorDocument = {
			width: 200,
			height: 200,
			nodes: [
				{
					id: 'g',
					type: 'group',
					children: [
						{ id: 'clip', type: 'path', fill: null, stroke: null, subpaths: [{ closed: true, anchors: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }] }] },
						{ id: 'photo', type: 'image', href: '/assets/p.png', x: 0, y: 0, width: 100, height: 100 }
					],
					mask: { type: 'clip' }
				}
			]
		};
		const back = parseVectorSvg(vectorDocumentToSvg(doc));
		const g = back.nodes[0] as VectorGroupNode;
		expect(g.mask?.type).toBe('clip');
		expect(g.children[1]).toEqual(doc.nodes[0].type === 'group' ? doc.nodes[0].children[1] : null);
	});
});

describe('vector image nodes: geometry, render data and editing', () => {
	const image: VectorImageNode = { id: 'i', type: 'image', href: '/assets/p.png', x: 10, y: 20, width: 100, height: 50 };

	it('is bounded and hit by its box', () => {
		expect(vectorNodeBounds(image)).toEqual({ x: 10, y: 20, width: 100, height: 50 });
		expect(hitTestVectorNode(image, { x: 60, y: 40 })).toBe(true);
		expect(hitTestVectorNode(image, { x: 5, y: 40 })).toBe(false);
		expect(hitTestVectorNode(image, { x: 8, y: 40 }, 3)).toBe(true);
		expect(hitTestVectorNode({ ...image, visible: false }, { x: 60, y: 40 })).toBe(false);
		const rotated = { ...image, x: 0, y: 0, transform: [0, 1, -1, 0, 0, 0] as const };
		expect(vectorNodeBounds(rotated)).toEqual({ x: -50, y: 0, width: 50, height: 100 });
		expect(hitTestVectorNode(rotated, { x: -25, y: 50 })).toBe(true);
		expect(hitTestVectorNode(rotated, { x: 25, y: 50 })).toBe(false);
	});

	it('scales into its box and keeps mirrors in its transform', () => {
		expect(transformVectorNode(image, [2, 0, 0, 2, 5, 5])).toEqual({ ...image, x: 25, y: 45, width: 200, height: 100 });
		const mirrored = transformVectorNode(image, [-1, 0, 0, 1, 0, 0]);
		expect(mirrored).toMatchObject({ x: 10, y: 20, width: 100, height: 50, transform: [-1, 0, 0, 1, 0, 0] });
		// Mirroring back returns to a plain box.
		expect(transformVectorNode(mirrored, [-1, 0, 0, 1, 0, 0])).toEqual(image);
	});

	it('renders as an image render node', () => {
		const data = getVectorSceneRenderData({ document: { width: 200, height: 200, nodes: [{ ...image, opacity: 0.5, blendMode: 'multiply', filters: [{ id: 'f1', type: 'dropShadow', params: { color: '#000000', opacity: 0.25, offsetX: 0, offsetY: 4, blur: 4, spread: 0 } } as never] }] }, viewport: { x: 0, y: 0, zoom: 1 } });
		const node = data.nodes[0] as VectorRenderImage;
		expect(node).toMatchObject({ kind: 'image', id: 'i', href: '/assets/p.png', x: 10, y: 20, width: 100, height: 50, preserveAspectRatio: 'xMidYMid meet', opacity: 0.5, blendMode: 'multiply' });
		expect(node.filter).toMatch(/^url\(#/);
		expect(data.filters).toHaveLength(1);
	});

	it('is listed as an image layer', () => {
		expect(vectorLayerKind(image)).toBe('image');
	});

	it('loads, selects, moves and resizes through the controller as one undo step each', () => {
		const c = new VectorEditorController({ document: { width: 300, height: 300, nodes: [image] } });
		c.select(['i']);
		expect(c.translate(5, -5).ok).toBe(true);
		expect(c.getNode('i')).toMatchObject({ x: 15, y: 15, width: 100, height: 50 });
		c.undo();
		expect(c.getNode('i')).toMatchObject({ x: 10, y: 20 });
		const id = c.importSvg(svg(`<image href="${PNG}" x="0" y="0" width="10" height="10"/>`));
		expect(id.ok).toBe(true);
		expect(c.getState().document.nodes.at(-1)).toMatchObject({ type: 'image', href: PNG });
		expect(c.toSvg()).toContain(`href="${PNG}"`);
	});
});

describe('vector image helpers', () => {
	it('normalizes preserveAspectRatio', () => {
		expect(sanitizeVectorImageAspectRatio('xMidYMid meet')).toBeUndefined();
		expect(sanitizeVectorImageAspectRatio('xMidYMid')).toBeUndefined();
		expect(sanitizeVectorImageAspectRatio('none')).toBe('none');
		expect(sanitizeVectorImageAspectRatio('  xMinYMax   meet ')).toBe('xMinYMax');
		expect(sanitizeVectorImageAspectRatio('defer xMaxYMax slice')).toBe('xMaxYMax slice');
		expect(sanitizeVectorImageAspectRatio('middle')).toBeUndefined();
		expect(sanitizeVectorImageAspectRatio('none slice')).toBeUndefined();
	});

	it('reads image fields from untrusted input with useful errors', () => {
		expect(readVectorImageFields({ href: ' /a.png ', width: 2, height: 3 })).toEqual({ href: '/a.png', x: 0, y: 0, width: 2, height: 3 });
		expect(() => readVectorImageFields({ href: '', width: 1, height: 1 })).toThrow('href must be a non-empty');
		expect(() => readVectorImageFields({ href: 'a', width: 0, height: 1 })).toThrow('width must be greater than 0.');
		expect(() => readVectorImageFields({ href: 'a', x: Number.NaN, width: 1, height: 1 })).toThrow('x must be a finite number.');
		expect(() => readVectorImageFields({ href: 'a', width: 1, height: 1, preserveAspectRatio: 'stretch' })).toThrow('preserveAspectRatio must be');
	});

	it('summarizes data URLs in listings', () => {
		expect(vectorImageHrefSummary('/assets/a.png')).toBe('/assets/a.png');
		expect(vectorImageHrefSummary(`data:image/png;base64,${'A'.repeat(4096)}`)).toBe('data:image/png;base64,… (3.0 KB)');
	});
});
