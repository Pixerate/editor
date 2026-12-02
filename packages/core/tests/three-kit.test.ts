// The three kit (Pixerate/surreal-ui#38): the 3-D chart renderer, with three.js, as a strings-only
// bundle for sandboxed pages, like the page kit (#814). jsdom has no WebGL, so these tests check the
// bundle and the page contract; drawing is checked in a real browser by the hosts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs build script without declarations.
import { buildThreeKit } from '../scripts/build-three-kit.mjs';
import { THREE_KIT, THREE_KIT_FILES, THREE_KIT_GUIDE, THREE_KIT_HASH, THREE_KIT_VERSION } from '../src/three-kit/index.js';
import { uiParadigms } from '../src/chart/ui-paradigms.js';

type KitWindow = Window & typeof globalThis & { pixerateThree: any; eval(code: string): unknown };

/** Runs the kit in a fresh jsdom page (nothing is fetched; jsdom has no WebGL). */
function page(html = '<!doctype html><html><body><div id="chart" style="width:480px;height:300px"></div></body></html>') {
	const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true });
	const w = dom.window as unknown as KitWindow;
	w.eval(THREE_KIT);
	return { dom, window: w, kit: w.pixerateThree };
}

/** Names the guide's export table documents: the backticked first cell of each row, before any `(`. */
function documentedNames(guide: string): string[] {
	const names: string[] = [];
	for (const line of guide.split('\n')) {
		const cell = /^\| `([\w.]+)/.exec(line);
		if (cell) names.push(cell[1]!);
	}
	return names;
}

describe('three kit bundle', () => {
	it('is built from the current sources, the same way every time', async () => {
		const a = await buildThreeKit();
		const b = await buildThreeKit();
		expect(a.source).toBe(b.source);
		expect(readFileSync(join(__dirname, '../src/three-kit/bundle.generated.ts'), 'utf8'), 'run node scripts/build-three-kit.mjs').toBe(a.source);
		expect(THREE_KIT_HASH).toBe(a.hash);
	}, 60_000);

	it('stays under its size budget and carries its version', () => {
		expect(Buffer.byteLength(THREE_KIT)).toBeLessThan(760_000);
		expect(THREE_KIT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
		expect(THREE_KIT).toContain(THREE_KIT_VERSION);
		expect(THREE_KIT_FILES).toEqual({ 'three-kit.js': THREE_KIT, 'three-kit.md': THREE_KIT_GUIDE });
	});

	it('loads nothing: no network, dynamic import, workers or eval', () => {
		for (const banned of ['fetch(', 'XMLHttpRequest', 'import(', 'new Worker', 'WebSocket', 'eval(', 'new Function', 'importScripts']) expect(THREE_KIT, banned).not.toContain(banned);
		expect(THREE_KIT).not.toContain('</script');
	});

	it("keeps three.js's licence notice", () => {
		expect(THREE_KIT).toContain('Three.js Authors');
		expect(THREE_KIT).toContain('SPDX-License-Identifier: MIT');
	});

	it('documents every export, and nothing else', () => {
		const { kit } = page();
		expect(documentedNames(THREE_KIT_GUIDE).sort()).toEqual(Object.keys(kit).sort());
		expect(kit.version).toBe(THREE_KIT_VERSION);
		expect(Object.keys(kit.views).sort()).toEqual(['angled', 'front', 'top']);
	});
});

describe('mountChart3d without WebGL', () => {
	const example = uiParadigms()[0]!.descriptor.example!;

	it('tells the host it cannot draw, so the host shows the fallback, and still names the chart', () => {
		const { dom, window, kit } = page();
		const sent: unknown[] = [];
		// As a page in a frame: the parent is another window that receives the messages.
		Object.defineProperty(window, 'parent', { value: { postMessage: (m: unknown) => sent.push(m) } });
		const host = window.document.getElementById('chart')!;
		const mount = kit.mountChart3d(host, { data: example, theme: 'dark' });
		expect(mount.drawn).toBe(false);
		expect(sent).toEqual([{ v: 1, type: 'error', message: expect.stringMatching(/WebGL/) }]);
		expect(host.getAttribute('aria-label')).toBe('Quarterly revenue');
		expect(host.querySelector('canvas')).not.toBeNull();
		// Messages it does not understand are ignored; a view or theme change tries again.
		window.dispatchEvent(new window.MessageEvent('message', { data: { v: 1, type: 'control', id: 'view', value: 'top' } }));
		window.dispatchEvent(new window.MessageEvent('message', { data: { v: 1, type: 'theme', mode: 'light', tokens: { '--sui-accent': '#ff0000' } } }));
		window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'control', id: 'view', value: 'front' } }));
		expect(sent).toHaveLength(3);
		mount.destroy();
		expect(host.children).toHaveLength(0);
		dom.window.close();
	});
});
