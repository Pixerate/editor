import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { createPanelLayoutState, PanelWorkspace, SpringPoint, memoryPanelStorage, withTip, type PanelChrome, type PanelLayoutState } from '../src/panel-layout';
import ImageRange from '../src/image-editor/controls/ImageRange.svelte';
import PanelTestTooltip from './fixtures/PanelTestTooltip.svelte';

const W = 1000;
const H = 700;

beforeAll(() => {
	// jsdom has no layout: give every element the workspace's size and a ResizeObserver that reports it.
	Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => W });
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => H });
	Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 288 });
	Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 200 });
	class RO {
		constructor(private cb: ResizeObserverCallback) {}
		observe(target: Element) {
			queueMicrotask(() => this.cb([{ target, contentRect: { width: W, height: H } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver));
		}
		unobserve() {}
		disconnect() {}
	}
	(globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;
	// Nor the Web Animations API, which Svelte transitions use: finish every animation at once.
	Element.prototype.animate = function () {
		const animation = { onfinish: null as null | (() => void), cancel() {}, finish() {}, currentTime: 0, playState: 'finished' };
		queueMicrotask(() => animation.onfinish?.());
		return animation as unknown as Animation;
	};
});

let cleanups: (() => void)[] = [];
afterEach(() => {
	cleanups.forEach((fn) => fn());
	cleanups = [];
});

const panelSnippet = createRawSnippet((id: () => string) => ({ render: () => `<p data-content="${id()}">Content of ${id()}</p>` }));

async function render(layout: PanelLayoutState, panels = [
	{ id: 'colour', title: 'Colour' },
	{ id: 'layers', title: 'Layers' }
], extra: { chrome?: PanelChrome; reducedMotion?: boolean } = {}) {
	const target = document.createElement('div');
	document.body.appendChild(target);
	const props = $state({ layout, panels, panel: panelSnippet, reducedMotion: true, ...extra });
	const instance = mount(PanelWorkspace, { target, props });
	flushSync();
	await tick();
	await Promise.resolve();
	flushSync();
	cleanups.push(() => {
		unmount(instance);
		target.remove();
		layout.dispose();
	});
	return { target, props };
}

function pointer(type: string, el: EventTarget, x: number, y: number) {
	const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
	Object.assign(event, { pointerId: 1, isPrimary: true });
	el.dispatchEvent(event);
	flushSync();
}

describe('PanelWorkspace (Svelte)', () => {
	it('opens every offered panel at once, each with its content', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		expect(target.querySelectorAll('[data-panel-root]').length).toBe(2);
		expect(target.querySelector('[data-content="colour"]')?.textContent).toBe('Content of colour');
		expect(target.querySelector('[data-content="layers"]')).not.toBeNull();
		expect(target.querySelector('[role="region"][aria-label="Panels"]')).not.toBeNull();
	});

	it('follows the panels the host offers', async () => {
		const layout = createPanelLayoutState();
		const { target, props } = await render(layout);
		props.panels = [{ id: 'layers', title: 'Layers' }];
		flushSync();
		expect([...target.querySelectorAll('[data-panel-root]')].map((e) => e.getAttribute('data-panel-root'))).toEqual(['layers']);
	});

	it('folds, closes and tucks from the title bar', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const colour = () => target.querySelector('[data-panel-root="colour"]') as HTMLElement;
		(colour().querySelector('[aria-label="Fold Colour"]') as HTMLButtonElement).click();
		flushSync();
		expect(layout.isFolded('colour')).toBe(true);
		expect(colour().dataset.panelFolded).toBe('true');
		expect(colour().querySelector('[aria-label="Unfold Colour"]')?.getAttribute('aria-expanded')).toBe('false');

		(colour().querySelector('[aria-label="Tuck Colour to the edge"]') as HTMLButtonElement).click();
		flushSync();
		expect(colour().dataset.panelTucked).toBe('right');
		const handle = colour().querySelector('button[aria-label="Show Colour"]') as HTMLButtonElement;
		handle.click();
		flushSync();
		expect(layout.isTucked('colour')).toBe(false);
		expect(layout.isFolded('colour')).toBe(false);

		(colour().querySelector('[aria-label="Close Colour"]') as HTMLButtonElement).click();
		flushSync();
		expect(target.querySelector('[data-panel-root="colour"]')).toBeNull();
	});

	it('double-clicking the title bar folds the panel', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const header = target.querySelector('[data-panel-root="layers"] [data-panel-header]')!;
		header.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		flushSync();
		expect(layout.isFolded('layers')).toBe(true);
	});

	it('drags a panel by its title bar and drops it where it lands', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const start = layout.frame('layers', { width: W, height: H });
		const title = target.querySelector('[data-panel-root="layers"] h2')!;
		let now = 1000;
		const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
		pointer('pointerdown', title, 500, 500);
		now += 16;
		pointer('pointermove', window, 400, 450);
		expect(layout.live?.panel).toBe('layers');
		now += 16;
		pointer('pointermove', window, 300, 400);
		// Held still before letting go: no fling.
		now += 200;
		pointer('pointerup', window, 300, 400);
		clock.mockRestore();
		expect(layout.live).toBeNull();
		const placed = layout.placementOf('layers')!;
		expect(placed.origin.x).toBeCloseTo(start.x - 200, 0);
		expect(placed.origin.y).toBeCloseTo(start.y - 100, 0);
	});

	it('carries a fling forward on release', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const start = layout.frame('layers', { width: W, height: H });
		const title = target.querySelector('[data-panel-root="layers"] h2')!;
		let now = 1000;
		const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
		pointer('pointerdown', title, 500, 500);
		now += 16;
		pointer('pointermove', window, 490, 500);
		now += 16;
		pointer('pointermove', window, 480, 500);
		pointer('pointerup', window, 480, 500);
		clock.mockRestore();
		expect(layout.placementOf('layers')!.origin.x).toBeLessThan(start.x - 20 - 50);
	});

	it('cancels a drag with Escape', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const title = target.querySelector('[data-panel-root="layers"] h2')!;
		pointer('pointerdown', title, 500, 500);
		pointer('pointermove', window, 300, 300);
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		flushSync();
		expect(layout.live).toBeNull();
		expect(layout.placementOf('layers')).toBeUndefined();
	});

	it('moves a panel with the arrow keys on its grip', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		const before = layout.frame('colour', { width: W, height: H });
		const grip = target.querySelector('[aria-label="Move Colour panel (arrow keys)"]')!;
		grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
		flushSync();
		expect(layout.placementOf('colour')?.origin).toEqual({ x: before.x - 48, y: before.y });
	});

	it('shows a tab group with a tablist and switches tabs by click and arrow keys', async () => {
		const layout = createPanelLayoutState();
		layout.combineAsTab('layers', 'colour');
		const { target } = await render(layout);
		expect(target.querySelectorAll('[data-panel-root]').length).toBe(1);
		const tabs = [...target.querySelectorAll('[role="tab"]')] as HTMLButtonElement[];
		expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Colour', 'Layers']);
		expect(tabs[1].getAttribute('aria-selected')).toBe('true');
		expect(target.querySelector('[role="tabpanel"] [data-content="layers"]')).not.toBeNull();
		tabs[0].click();
		flushSync();
		expect(layout.activeTab('colour')).toBe('colour');
		tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		flushSync();
		expect(layout.activeTab('colour')).toBe('layers');
	});

	it('drags a tab out of its group to make it a panel of its own', async () => {
		const layout = createPanelLayoutState();
		layout.combineAsTab('layers', 'colour');
		const { target } = await render(layout);
		const tab = target.querySelector('[data-panel-tab="layers"]')!;
		pointer('pointerdown', tab, 600, 100);
		pointer('pointermove', window, 560, 300);
		expect(layout.tabHost('layers')).toBeUndefined();
		pointer('pointerup', window, 560, 300);
		flushSync();
		expect(target.querySelectorAll('[data-panel-root]').length).toBe(2);
	});

	it('keeps the arrangement through its storage', async () => {
		const storage = memoryPanelStorage();
		const first = createPanelLayoutState({ storage, key: 'image', saveDelay: 0 });
		const a = await render(first);
		(a.target.querySelector('[aria-label="Fold Layers"]') as HTMLButtonElement).click();
		flushSync();
		cleanups.forEach((fn) => fn());
		cleanups = [];
		const second = createPanelLayoutState({ storage, key: 'image' });
		await second.ready;
		const b = await render(second);
		expect((b.target.querySelector('[data-panel-root="layers"]') as HTMLElement).dataset.panelFolded).toBe('true');
	});
});

describe('SpringPoint', () => {
	it('jumps with instant moves and when there is no animation frame', () => {
		const point = new SpringPoint({ x: 0, y: 0 });
		point.set({ x: 10, y: 20 }, { instant: true });
		expect([point.x, point.y]).toEqual([10, 20]);
		point.set({ x: 30, y: 40 }, { instant: { x: true } });
		expect(point.x).toBe(30);
		point.dispose();
	});
});

describe('PanelWorkspace chrome, folded groups, guides (Svelte)', () => {
	it("uses the host's classes in place of the default look", async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout, undefined, {
			chrome: { classes: { surface: 'glass-test', control: 'control-test', grip: 'grip-test' } }
		});
		const card = target.querySelector('[data-panel-root="colour"] [role="group"]')!;
		expect(card.className).toContain('glass-test');
		expect(card.className).not.toContain('bg-background/95');
		expect(target.querySelector('[aria-label="Close Colour"]')!.className).toContain('control-test');
		expect(target.querySelector('.grip-test')).not.toBeNull();
	});

	it("wraps every control in the host's tooltip, keeping both click handlers", async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout, undefined, { chrome: { Tooltip: PanelTestTooltip } });
		const fold = target.querySelector<HTMLButtonElement>('[aria-label="Fold Colour"]')!;
		expect(fold.getAttribute('data-tip-trigger')).toBe('Fold');
		expect(fold.hasAttribute('title')).toBe(false);
		(globalThis as { tipClicks?: number }).tipClicks = 0;
		fold.click();
		flushSync();
		expect((globalThis as { tipClicks?: number }).tipClicks).toBe(1);
		expect(layout.isFolded('colour')).toBe(true);
	});

	it('falls back to a title without a host tooltip', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		expect(target.querySelector('[aria-label="Fold Colour"]')!.getAttribute('title')).toBe('Fold');
	});

	it('shows a folded group as one row per other tab, still one group', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout, [
			{ id: 'colour', title: 'Colour' },
			{ id: 'paint', title: 'Brush' },
			{ id: 'layers', title: 'Layers' }
		]);
		layout.combineAsTab('paint', 'colour');
		layout.combineAsTab('layers', 'colour');
		layout.selectTab('colour');
		layout.setFolded('colour', true);
		flushSync();
		await tick();
		expect(target.querySelectorAll('[data-panel-root]').length).toBe(1);
		const rows = [...target.querySelectorAll<HTMLButtonElement>('[data-panel-folded-row]')].map((r) => r.dataset.panelFoldedRow);
		expect(rows).toEqual(['paint', 'layers']);
		target.querySelector<HTMLButtonElement>('[data-panel-folded-row="layers"]')!.click();
		flushSync();
		expect(layout.isFolded('colour')).toBe(false);
		expect(layout.activeTab('colour')).toBe('layers');
		expect(layout.tabs('colour')).toEqual(['colour', 'paint', 'layers']);
	});

	it('drags a folded group as one from any of its rows', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		layout.combineAsTab('layers', 'colour');
		layout.setFolded('colour', true);
		flushSync();
		await tick();
		const row = target.querySelector('[data-panel-folded-row]')!;
		const before = layout.frame('colour', { width: W, height: H });
		pointer('pointerdown', row, 500, 300);
		pointer('pointermove', window, 400, 320);
		pointer('pointerup', window, 400, 320);
		expect(layout.tabs('colour')).toEqual(['colour', 'layers']);
		expect(layout.frame('colour', { width: W, height: H }).x).toBeLessThan(before.x);
	});

	it('draws a guide while a dragged panel holds an edge', async () => {
		const layout = createPanelLayoutState();
		const { target } = await render(layout);
		layout.drag('colour', { x: 14, y: 300 }, { width: W, height: H }, { left: 0, right: 0, top: 0, bottom: 0 });
		flushSync();
		expect(target.querySelector('[data-panel-guide]')).not.toBeNull();
		layout.cancelDrag();
		flushSync();
		await tick();
		await Promise.resolve();
		flushSync();
		expect(layout.live).toBeNull();
	});

	it('runs a tooltip handler and the control handler in that order', () => {
		const calls: string[] = [];
		const merged = withTip({ onclick: () => calls.push('tip'), 'data-x': 1 }, { onclick: () => calls.push('own') });
		(merged.onclick as (e: Event) => void)(new Event('click'));
		expect(calls).toEqual(['tip', 'own']);
		expect(merged['data-x']).toBe(1);
	});
});

describe('ImageRange colour-scale track (Svelte)', () => {
	it('draws the scale as the track', () => {
		const target = document.createElement('div');
		document.body.appendChild(target);
		const instance = mount(ImageRange, {
			target,
			props: { value: 0, min: -100, max: 100, step: 1, label: 'Temperature', oninput: () => {}, track: 'linear-gradient(to right, blue, yellow)' }
		});
		flushSync();
		const bar = target.querySelector<HTMLElement>('[aria-hidden="true"]')!;
		expect(bar.style.background).toContain('linear-gradient');
		expect(target.querySelector('input[type="range"]')!.getAttribute('aria-label')).toBe('Temperature');
		unmount(instance);
		target.remove();
	});

	it('draws an ordinary range without a track', () => {
		const target = document.createElement('div');
		document.body.appendChild(target);
		const instance = mount(ImageRange, { target, props: { value: 0, min: 0, max: 1, step: 0.1, label: 'Opacity', oninput: () => {} } });
		flushSync();
		expect(target.querySelector('[aria-hidden="true"]')).toBeNull();
		unmount(instance);
		target.remove();
	});
});

describe('PanelWorkspace tab strip (Svelte)', () => {
	it('spells out only the active tab when tabs have icons', async () => {
		const layout = createPanelLayoutState();
		const target = document.createElement('div');
		document.body.appendChild(target);
		const icon = createRawSnippet((id: () => string) => ({ render: () => `<i data-icon="${id()}"></i>` }));
		const instance = mount(PanelWorkspace, {
			target,
			props: { layout, panels: [{ id: 'colour', title: 'Colour' }, { id: 'paint', title: 'Brush Options' }], panel: panelSnippet, icon, reducedMotion: true }
		});
		flushSync();
		await tick();
		layout.combineAsTab('paint', 'colour');
		layout.selectTab('colour');
		flushSync();
		const brush = target.querySelector<HTMLElement>('[data-panel-tab="paint"]')!;
		expect(brush.querySelector('.sr-only')?.textContent).toBe('Brush Options');
		expect(brush.getAttribute('role')).toBe('tab');
		expect(target.querySelector('[data-panel-tab="colour"] .sr-only')).toBeNull();
		unmount(instance);
		target.remove();
		layout.dispose();
	});
});
