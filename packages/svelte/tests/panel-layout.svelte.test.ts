import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { createPanelLayoutState, PanelWorkspace, SpringPoint, memoryPanelStorage, type PanelLayoutState } from '../src/panel-layout';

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
]) {
	const target = document.createElement('div');
	document.body.appendChild(target);
	const props = $state({ layout, panels, panel: panelSnippet, reducedMotion: true });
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
