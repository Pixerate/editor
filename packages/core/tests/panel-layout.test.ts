import { describe, expect, it, vi } from 'vitest';
import {
  clampOrigin,
  magnetPull,
  createPanelLayout,
  memoryPanelStorage,
  momentumDistance,
  parseSavedPanelLayout,
  projectRelease,
  rubberband,
  rubberbandClamp,
  seamRect,
  springEasing,
  springSettled,
  springStep,
  webPanelStorage,
  type PanelInsets,
  type PanelLayoutStorage,
} from '../src/panel-layout';

const bounds = { width: 1000, height: 700 };
const size = { width: 280, height: 300 };
const insets: PanelInsets = { left: 72, right: 72, top: 68, bottom: 0 };
const railOnly: PanelInsets = { left: 0, right: 72, top: 0, bottom: 0 };

function layoutWith(panels: string[]) {
  const layout = createPanelLayout();
  for (const panel of panels) {
    layout.show(panel);
    layout.measure(panel, size);
  }
  return layout;
}

const origin = (layout: ReturnType<typeof createPanelLayout>, id: string, b = bounds, i = insets) => {
  const f = layout.frame(id, b, i);
  return { x: f.x, y: f.y };
};

describe('panel layout: opening, closing and stacking', () => {
  it('shows a panel in front, unfolded, and toggles it closed', () => {
    const layout = createPanelLayout();
    layout.show('a');
    layout.show('b');
    layout.toggleFolded('a');
    layout.show('a');
    expect(layout.getSnapshot().open).toEqual(['b', 'a']);
    expect(layout.isFolded('a')).toBe(false);
    layout.toggle('a');
    expect(layout.getSnapshot().open).toEqual(['b']);
  });

  it('keeps several panels open at once', () => {
    const layout = createPanelLayout();
    for (const p of ['a', 'b', 'c']) layout.show(p);
    expect(layout.visibleRoots()).toEqual(['a', 'b', 'c']);
    expect(layout.frontmost()).toBe('c');
    layout.bringToFront('a');
    expect(layout.visibleRoots()).toEqual(['b', 'c', 'a']);
  });

  it('stacks unmoved panels in columns inside the right inset', () => {
    const layout = layoutWith(['paper', 'layers', 'guides', 'notes']);
    layout.move('paper', { x: 100, y: 200 });
    expect(origin(layout, 'paper', bounds, railOnly)).toEqual({ x: 100, y: 200 });
    expect(origin(layout, 'layers', bounds, railOnly)).toEqual({ x: 648, y: 12 });
    expect(origin(layout, 'guides', bounds, railOnly)).toEqual({ x: 648, y: 322 });
    // The column is full, so the next starts to the left.
    expect(origin(layout, 'notes', bounds, railOnly)).toEqual({ x: 358, y: 12 });
    expect(origin(layout, 'layers', bounds, { ...railOnly, top: 66 })).toEqual({ x: 648, y: 66 });
  });

  it('stacks in the order the host offers panels, not in stacking order', () => {
    const layout = layoutWith(['a', 'b']);
    layout.setAvailable(['a', 'b']);
    layout.bringToFront('a');
    expect(origin(layout, 'a', bounds, railOnly)).toEqual({ x: 648, y: 12 });
    expect(origin(layout, 'b', bounds, railOnly)).toEqual({ x: 648, y: 322 });
  });

  it('keeps panels inside the workspace', () => {
    const layout = layoutWith(['a']);
    layout.move('a', { x: 900, y: -40 });
    expect(origin(layout, 'a', bounds, railOnly)).toEqual({ x: 708, y: 12 });
    expect(clampOrigin({ x: 50, y: 50 }, size, { width: 200, height: 200 }, 12)).toEqual({ x: 12, y: 12 });
  });
});

describe('panel layout: panels the host offers', () => {
  it('opens a panel the first time it is offered and keeps a closed one closed', () => {
    const layout = createPanelLayout();
    layout.setAvailable(['a', 'b']);
    expect(layout.visibleRoots().sort()).toEqual(['a', 'b']);
    layout.close('a');
    layout.setAvailable(['b']);
    layout.setAvailable(['a', 'b', 'c']);
    expect(layout.isOpen('a')).toBe(false);
    expect(layout.isOpen('c')).toBe(true);
    layout.reveal('a');
    expect(layout.isShown('a')).toBe(true);
  });

  it('hides panels the host no longer offers but keeps their place', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 100 });
    layout.setAvailable(['b']);
    expect(layout.visibleRoots()).toEqual(['b']);
    layout.setAvailable(['a', 'b']);
    expect(origin(layout, 'a')).toEqual({ x: 100, y: 100 });
  });

  it('draws a tab group while any of its tabs is offered', () => {
    const layout = layoutWith(['a', 'b']);
    layout.combineAsTab('b', 'a');
    layout.setAvailable(['b']);
    expect(layout.visibleRoots()).toEqual(['a']);
    expect(layout.tabs('a')).toEqual(['b']);
    expect(layout.activeTab('a')).toBe('b');
  });

  it('frees a panel glued to a host that is not drawn', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 50 });
    layout.place('b', { origin: { x: 400, y: 400 }, glue: { host: 'a', side: 'bottom', offset: 0 } });
    expect(origin(layout, 'b')).toEqual({ x: 100, y: 360 });
    layout.setAvailable(['b']);
    expect(origin(layout, 'b')).toEqual({ x: 400, y: 388 });
  });
});

describe('panel layout: snapping and gluing', () => {
  it('leaves a panel where it is dropped when nothing is near', () => {
    const layout = layoutWith(['a']);
    expect(layout.snap('a', { x: 300, y: 200 }, bounds, insets)).toEqual({ origin: { x: 300, y: 200 } });
  });

  it('pulls a panel onto a nearby edge and holds it there as the workspace resizes', () => {
    const layout = layoutWith(['a']);
    layout.drag('a', { x: 1000 - 72 - 280 - 15, y: 700 - 12 - 300 - 9 }, bounds, insets);
    layout.endDrag('a');
    const place = layout.getSnapshot().placements.a;
    expect(place.holdX).toEqual({ far: true, inset: 72 });
    expect(place.holdY).toEqual({ far: true, inset: 12 });
    expect(origin(layout, 'a')).toEqual({ x: 648, y: 388 });
    expect(origin(layout, 'a', { width: 1200, height: 900 })).toEqual({ x: 848, y: 588 });
  });

  it('glues a panel dropped under another and moves it with its host', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 50 });
    layout.drag('b', { x: 112, y: 50 + 300 + 10 + 14 }, bounds, insets);
    layout.endDrag('b');
    expect(layout.getSnapshot().placements.b.glue).toEqual({ host: 'a', side: 'bottom', offset: 0 });
    expect(origin(layout, 'b')).toEqual({ x: 100, y: 360 });
    layout.move('a', { x: 200, y: 20 });
    expect(origin(layout, 'b')).toEqual({ x: 200, y: 330 });
    layout.toggleFolded('a');
    layout.measure('a', { width: 280, height: 44 });
    expect(origin(layout, 'b')).toEqual({ x: 200, y: 74 });
  });

  it('glues a panel dropped beside another to its side', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 50 });
    layout.drag('b', { x: 100 + 280 + 10 + 18, y: 54 }, bounds, insets);
    layout.endDrag('b');
    expect(layout.getSnapshot().placements.b.glue).toEqual({ host: 'a', side: 'right', offset: 0 });
    expect(origin(layout, 'b')).toEqual({ x: 390, y: 50 });
  });

  it('never glues a panel to one glued to it', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 50 });
    layout.place('b', { origin: { x: 0, y: 0 }, glue: { host: 'a', side: 'bottom', offset: 0 } });
    expect(layout.snap('a', { x: 100, y: 360 - 10 - 300 + 5 }, bounds, insets).glue).toBeUndefined();
    expect([...layout.gluedTo('a')]).toEqual(['b']);
    // Nor accepts a placement that would make a cycle.
    layout.place('a', { origin: { x: 0, y: 0 }, glue: { host: 'b', side: 'top', offset: 0 } });
    expect(layout.getSnapshot().placements.a.glue).toBeUndefined();
  });

  it('leaves glued panels where they are when their host closes', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 100, y: 50 });
    layout.place('b', { origin: { x: 0, y: 0 }, glue: { host: 'a', side: 'bottom', offset: 0 } });
    expect(origin(layout, 'b')).toEqual({ x: 100, y: 360 });
    layout.close('a');
    expect(layout.getSnapshot().placements.b).toEqual({ origin: { x: 100, y: 360 } });
    expect(origin(layout, 'b')).toEqual({ x: 100, y: 360 });
  });

  it('draws a dragged panel where it would land and keeps it on drop', () => {
    const layout = layoutWith(['a']);
    layout.drag('a', { x: 18, y: 200 }, bounds, insets);
    expect(layout.getSnapshot().live?.panel).toBe('a');
    expect(origin(layout, 'a')).toEqual({ x: 12, y: 200 });
    expect(layout.getSnapshot().placements.a).toBeUndefined();
    layout.endDrag('a');
    expect(layout.getSnapshot().live).toBeNull();
    expect(layout.getSnapshot().placements.a.holdX).toEqual({ far: false, inset: 12 });
  });

  it('puts a cancelled drag back', () => {
    const layout = layoutWith(['a']);
    layout.move('a', { x: 300, y: 300 });
    layout.drag('a', { x: 500, y: 100 }, bounds, insets);
    layout.cancelDrag();
    expect(origin(layout, 'a')).toEqual({ x: 300, y: 300 });
  });
});

describe('panel layout: tucking', () => {
  it('tucks a panel pushed to the workspace border, slides it and pulls it back out', () => {
    const layout = layoutWith(['a']);
    layout.drag('a', { x: 0, y: 220 }, bounds, insets);
    layout.endDrag('a');
    expect(layout.isTucked('a')).toBe(true);
    expect(layout.tuckOf('a')).toEqual({ side: 'left', offset: 220 });
    layout.slideTucked('a', 340, bounds);
    expect(layout.tuckOf('a')).toEqual({ side: 'left', offset: 340 });
    layout.untuck('a', bounds, insets);
    expect(layout.isTucked('a')).toBe(false);
    expect(origin(layout, 'a')).toEqual({ x: 72, y: 340 });
  });

  it('draws a tucked panel at its handle size and pulls it out at its full size', () => {
    const layout = layoutWith(['a']);
    layout.tuck('a', 'right', 100);
    layout.measure('a', { width: 120, height: 36 }, { tucked: true });
    expect(layout.frame('a', bounds, insets)).toEqual({ x: 880, y: 100, width: 120, height: 36 });
    layout.untuck('a', bounds, insets);
    expect(layout.frame('a', bounds, insets)).toEqual({ x: 648, y: 100, width: 280, height: 300 });
  });

  it('rubber-bands a slide past the end and settles inside on release', () => {
    const layout = layoutWith(['a']);
    layout.tuck('a', 'left', 40);
    layout.slideTucked('a', -20, bounds, { rubberband: true });
    const live = layout.tuckOf('a')!.offset;
    expect(live).toBeLessThan(12);
    expect(live).toBeGreaterThan(-20);
    layout.slideTucked('a', live, bounds);
    expect(layout.tuckOf('a')!.offset).toBe(12);
  });

  it('reveals a tucked panel', () => {
    const layout = layoutWith(['a']);
    layout.tuck('a', 'top', 200);
    layout.toggleFolded('a');
    layout.reveal('a');
    expect(layout.isTucked('a')).toBe(false);
    expect(layout.isFolded('a')).toBe(false);
  });
});

describe('panel layout: tabs', () => {
  it('combines a panel dropped on another header as a tab, and detaches it', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 200, y: 100 });
    layout.drag('b', { x: 205, y: 108 }, bounds, insets);
    expect(layout.getSnapshot().live?.placement.tabInto).toBe('a');
    layout.endDrag('b');
    expect(layout.tabs('a')).toEqual(['a', 'b']);
    expect(layout.activeTab('a')).toBe('b');
    expect(layout.visibleRoots()).toEqual(['a']);
    layout.selectTab('a');
    expect(layout.activeTab('a')).toBe('a');
    layout.detachTab('b', { x: 520, y: 140 });
    expect(layout.tabs('a')).toEqual(['a']);
    expect(layout.visibleRoots()).toContain('b');
    expect(origin(layout, 'b')).toEqual({ x: 520, y: 140 });
  });

  it('keeps a hovering panel under the pointer instead of jumping to the host', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 200, y: 100 });
    const place = layout.snap('b', { x: 215, y: 118 }, bounds, insets);
    expect(place.tabInto).toBe('a');
    expect(place.origin).toEqual({ x: 215, y: 118 });
  });

  it('reveals a tab behind another before closing it', () => {
    const layout = layoutWith(['paint', 'layers']);
    layout.move('paint', { x: 160, y: 120 });
    layout.combineAsTab('layers', 'paint');
    expect(layout.activeTab('paint')).toBe('layers');
    layout.toggleOrReveal('paint');
    expect(layout.activeTab('paint')).toBe('paint');
    layout.toggleOrReveal('paint');
    expect(layout.isOpen('paint')).toBe(false);
    expect(layout.isOpen('layers')).toBe(true);
  });

  it('hands the group, its place and its glue to the next tab when the host closes', () => {
    const layout = layoutWith(['a', 'b', 'c', 'd']);
    layout.move('a', { x: 200, y: 100 });
    layout.combineAsTab('b', 'a');
    layout.combineAsTab('c', 'a');
    layout.place('d', { origin: { x: 0, y: 0 }, glue: { host: 'a', side: 'bottom', offset: 0 } });
    layout.toggleFolded('a');
    layout.close('a');
    expect(layout.tabs('b')).toEqual(['b', 'c']);
    expect(layout.getSnapshot().placements.b.origin).toEqual({ x: 200, y: 100 });
    expect(layout.getSnapshot().placements.d.glue?.host).toBe('b');
    expect(layout.isFolded('b')).toBe(true);
  });

  it('brings a host’s tabs along when it joins another group', () => {
    const layout = layoutWith(['a', 'b', 'c']);
    layout.combineAsTab('c', 'b');
    layout.combineAsTab('b', 'a');
    expect(layout.tabs('a')).toEqual(['a', 'b', 'c']);
    expect(layout.tabHost('c')).toBe('a');
  });

  it('detaching the host leaves the next tab heading the group in place', () => {
    const layout = layoutWith(['a', 'b']);
    layout.move('a', { x: 200, y: 100 });
    layout.combineAsTab('b', 'a');
    layout.detachTab('a', { x: 500, y: 300 });
    expect(layout.tabHost('b')).toBeUndefined();
    expect(origin(layout, 'b')).toEqual({ x: 200, y: 100 });
    expect(origin(layout, 'a')).toEqual({ x: 500, y: 300 });
  });

  it('resets to the column with no groups', () => {
    const layout = layoutWith(['a', 'b']);
    layout.combineAsTab('b', 'a');
    layout.tuck('a', 'left', 100);
    layout.reset();
    expect(layout.tabs('a')).toEqual(['a']);
    expect(layout.isTucked('a')).toBe(false);
    expect(layout.visibleRoots().length).toBe(2);
  });
});

describe('panel layout: persistence', () => {
  it('remembers open panels, folds, places, tabs and what it has seen', async () => {
    const storage = memoryPanelStorage();
    const layout = createPanelLayout({ storage, key: 'k', saveDelay: 0 });
    layout.show('a');
    layout.show('b');
    layout.show('c');
    layout.toggleFolded('a');
    layout.move('b', { x: 40, y: 80 });
    layout.combineAsTab('c', 'b');

    const restored = createPanelLayout({ storage, key: 'k' });
    await restored.ready;
    expect(restored.getSnapshot().open).toEqual(layout.getSnapshot().open);
    expect(restored.isFolded('a')).toBe(true);
    expect(restored.getSnapshot().placements.b.origin).toEqual({ x: 40, y: 80 });
    expect(restored.tabs('b')).toEqual(['b', 'c']);
    expect(restored.getSnapshot().known).toEqual(['a', 'b', 'c']);
  });

  it('gathers changes before saving and saves on flush', () => {
    vi.useFakeTimers();
    try {
      const save = vi.fn();
      const layout = createPanelLayout({ storage: { load: () => undefined, save }, saveDelay: 200 });
      layout.show('a');
      layout.show('b');
      expect(save).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(save).toHaveBeenCalledTimes(1);
      layout.show('c');
      layout.flush();
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not save while dragging or measuring', () => {
    const save = vi.fn();
    const layout = createPanelLayout({ storage: { load: () => undefined, save }, saveDelay: 0 });
    layout.show('a');
    save.mockClear();
    layout.measure('a', size);
    layout.drag('a', { x: 300, y: 300 }, bounds, insets);
    expect(save).not.toHaveBeenCalled();
    layout.endDrag('a');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('loads from async storage, unless the person changed the layout first', async () => {
    const saved = { version: 1, open: ['x'], folded: [], placements: {}, tabGroups: {}, activeTabs: {}, known: ['x'] };
    const slow: PanelLayoutStorage = { load: async () => saved, save: () => undefined };
    const a = createPanelLayout({ storage: slow });
    await a.ready;
    expect(a.getSnapshot().open).toEqual(['x']);

    const b = createPanelLayout({ storage: slow });
    b.show('y');
    await b.ready;
    expect(b.getSnapshot().open).toEqual(['y']);
  });

  it('keeps panels offered before storage answered', async () => {
    const saved = { version: 1, open: ['x'], folded: [], placements: {}, tabGroups: {}, activeTabs: {}, known: ['x'] };
    const layout = createPanelLayout({ storage: { load: async () => saved, save: () => undefined } });
    layout.setAvailable(['x', 'y']);
    await layout.ready;
    expect(layout.visibleRoots().sort()).toEqual(['x', 'y']);
  });

  it('ignores broken saved layouts and broken entries', () => {
    expect(parseSavedPanelLayout(null)).toBeNull();
    expect(parseSavedPanelLayout({ version: 2 })).toBeNull();
    const parsed = parseSavedPanelLayout({
      version: 1,
      open: ['a', 'a', 3, 'b'],
      folded: 'nope',
      placements: {
        a: { origin: { x: 1, y: 2 }, glue: { host: 'b', side: 'sideways', offset: 0 } },
        b: { origin: { x: 'no' } },
        c: { origin: { x: 1, y: 1 }, glue: { host: 'c', side: 'top', offset: 0 } },
      },
      tabGroups: { a: ['a', 'b'], b: ['c'] },
      activeTabs: { a: 'z' },
    });
    expect(parsed).toEqual({
      version: 1,
      open: ['a', 'b'],
      folded: [],
      placements: { a: { origin: { x: 1, y: 2 } } },
      tabGroups: { a: ['b'] },
      activeTabs: {},
      known: [],
    });
  });

  it('survives storage that throws', async () => {
    const layout = createPanelLayout({
      storage: {
        load: () => {
          throw new Error('blocked');
        },
        save: () => {
          throw new Error('full');
        },
      },
      saveDelay: 0,
    });
    await layout.ready;
    expect(() => layout.show('a')).not.toThrow();
  });

  it('round-trips through web storage', async () => {
    const store = new Map<string, string>();
    const web = webPanelStorage({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    const layout = createPanelLayout({ storage: web, key: 'w', saveDelay: 0 });
    layout.show('a');
    const restored = createPanelLayout({ storage: web, key: 'w' });
    await restored.ready;
    expect(restored.isOpen('a')).toBe(true);
    store.set('w', '{not json');
    expect(web.load('w')).toBeUndefined();
  });

  it('notifies subscribers with a new snapshot on each change', () => {
    const layout = createPanelLayout();
    const seen: unknown[] = [];
    const stop = layout.subscribe((s) => seen.push(s));
    const before = layout.getSnapshot();
    layout.show('a');
    expect(seen).toHaveLength(1);
    expect(layout.getSnapshot()).not.toBe(before);
    expect(Object.isFrozen(layout.getSnapshot())).toBe(true);
    stop();
    layout.show('b');
    expect(seen).toHaveLength(1);
  });
});

describe('panel layout: motion maths', () => {
  it('projects a release by a share of its coast and keeps it inside', () => {
    const v = { x: -1000, y: 500 };
    const p = projectRelease({ x: 300, y: 200 }, v, size, bounds, { margin: 12 });
    expect(p.x).toBeCloseTo(300 + momentumDistance(-1000) * 0.35);
    expect(p.y).toBeCloseTo(200 + momentumDistance(500) * 0.35);
    expect(projectRelease({ x: 30, y: 200 }, { x: -5000, y: 0 }, size, bounds, { margin: 12 }).x).toBe(12);
  });

  it('resists overshoot progressively without passing the limit', () => {
    const overshoot = -50;
    const damped = rubberband(overshoot, 1000);
    expect(damped).toBeLessThan(0);
    expect(damped).toBeGreaterThan(overshoot);
    const expected = (overshoot * 1000 * 0.55) / (1000 + 0.55 * Math.abs(overshoot));
    expect(damped).toBeCloseTo(expected, 6);
    const rb = rubberbandClamp({ x: 12 + overshoot, y: 200 }, size, bounds, 12);
    expect(rb.x).toBeCloseTo(12 + expected, 6);
    expect(rb.y).toBe(200);
    expect(Math.abs(rubberband(-1e9, 1000))).toBeLessThan(1000);
  });

  it('draws the seam between glued panels along their shared stretch', () => {
    const host = { x: 100, y: 50, width: 280, height: 300 };
    const panel = { x: 100, y: 360, width: 280, height: 300 };
    expect(seamRect(host, panel, 'bottom')).toEqual({ x: 118, y: 353, width: 244, height: 4 });
  });

  for (const dampingFraction of [0.5, 0.82, 1, 1.4]) {
    it(`settles a spring at damping ${dampingFraction} whatever the frame rate`, () => {
      const params = { response: 0.22, dampingFraction };
      const run = (dt: number) => {
        let axis = { value: 0, velocity: 0 };
        for (let t = 0; t < 0.1 - 1e-9; t += dt) axis = springStep(axis, 100, params, dt);
        return axis;
      };
      const coarse = run(1 / 30);
      const fine = run(1 / 240);
      expect(coarse.value).toBeCloseTo(fine.value, 3);
      let axis = { value: 0, velocity: 0 };
      for (let i = 0; i < 600; i++) axis = springStep(axis, 100, params, 1 / 120);
      expect(springSettled(axis, 100)).toBe(true);
    });
  }

  it('overshoots below critical damping and never above it', () => {
    const peak = (dampingFraction: number) => {
      let axis = { value: 0, velocity: 0 };
      let max = 0;
      for (let i = 0; i < 240; i++) {
        axis = springStep(axis, 1, { response: 0.3, dampingFraction }, 1 / 120);
        max = Math.max(max, axis.value);
      }
      return max;
    };
    expect(peak(0.6)).toBeGreaterThan(1.05);
    expect(peak(1)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('keeps velocity when retargeted, so motion is interruptible', () => {
    const params = { response: 0.22, dampingFraction: 0.82 };
    let axis = { value: 0, velocity: 0 };
    for (let i = 0; i < 6; i++) axis = springStep(axis, 100, params, 1 / 120);
    const moving = axis.velocity;
    expect(moving).toBeGreaterThan(0);
    const next = springStep(axis, -100, params, 1 / 1000);
    expect(next.velocity).toBeGreaterThan(0);
    expect(next.velocity).toBeLessThan(moving * 1.5);
  });

  it('carries a fling velocity into the settle', () => {
    const params = { response: 0.22, dampingFraction: 0.82 };
    const flung = springStep({ value: 0, velocity: 2000 }, 0, params, 1 / 60);
    expect(flung.value).toBeGreaterThan(0);
  });

  it('turns a spring into a CSS linear() easing that ends at 1', () => {
    const { easing, duration, at } = springEasing({ response: 0.3, dampingFraction: 0.8 });
    expect(easing.startsWith('linear(0, ')).toBe(true);
    expect(easing.endsWith(', 1)')).toBe(true);
    expect(duration).toBeGreaterThan(200);
    expect(duration).toBeLessThan(1500);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(1);
    expect(at(0.5)).toBeGreaterThan(0.5);
  });
});

describe('panel layout: default docks', () => {
  const dock = (p: string) => (p === 'layers' ? { side: 'left' as const } : { side: 'right' as const, group: 'inspectors' });
  const offered = (layout: ReturnType<typeof createPanelLayout>, panels: string[]) => {
    layout.setAvailable(panels);
    for (const p of panels) layout.measure(p, size);
  };

  it('stacks a left-docked panel against the left inset and groups the rest on the right', () => {
    const layout = createPanelLayout({ defaultDock: dock });
    offered(layout, ['colour', 'paint', 'layers']);
    expect(origin(layout, 'layers')).toEqual({ x: insets.left, y: insets.top });
    expect(layout.tabs('colour')).toEqual(['colour', 'paint']);
    expect(layout.visibleRoots().sort()).toEqual(['colour', 'layers']);
    expect(origin(layout, 'colour')).toEqual({ x: bounds.width - insets.right - size.width, y: insets.top });
  });

  it('opens a panel offered later as a tab of its default group', () => {
    const layout = createPanelLayout({ defaultDock: dock });
    offered(layout, ['colour', 'layers']);
    offered(layout, ['colour', 'selection', 'layers']);
    expect(layout.tabs('colour')).toEqual(['colour', 'selection']);
  });

  it('leaves a group the person moved alone, starting a new one on the right', () => {
    const layout = createPanelLayout({ defaultDock: dock });
    offered(layout, ['colour', 'layers']);
    layout.move('colour', { x: 400, y: 300 });
    offered(layout, ['colour', 'selection', 'layers']);
    expect(layout.tabs('colour')).toEqual(['colour']);
    expect(layout.visibleRoots()).toContain('selection');
  });

  it('puts every panel back in its dock and group on reset', () => {
    const layout = createPanelLayout({ defaultDock: dock });
    offered(layout, ['colour', 'paint', 'layers']);
    layout.detachTab('paint', { x: 300, y: 300 });
    layout.move('layers', { x: 500, y: 200 });
    layout.reset();
    expect(layout.tabs('colour')).toEqual(['colour', 'paint']);
    expect(origin(layout, 'layers')).toEqual({ x: insets.left, y: insets.top });
  });

  it('keeps the old right-hand column without docks', () => {
    const layout = createPanelLayout();
    offered(layout, ['colour', 'layers']);
    expect(layout.visibleRoots().length).toBe(2);
    expect(origin(layout, 'layers').x).toBe(bounds.width - insets.right - size.width);
  });
});

describe('panel layout: magnetism', () => {
  it('draws more the nearer a panel comes, never past the target', () => {
    expect(magnetPull(60, 24, 56)).toBe(0);
    expect(magnetPull(56, 24, 56)).toBe(0);
    const far = magnetPull(50, 24, 56);
    const near = magnetPull(30, 24, 56);
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far);
    expect(magnetPull(24, 24, 56)).toBe(24);
    for (let d = 25; d < 56; d++) expect(d - magnetPull(d, 24, 56)).toBeGreaterThan(0);
  });

  it('keeps a dragged panel moving with the pointer as it nears an edge', () => {
    let last = -Infinity;
    for (let x = 160; x >= 100; x--) {
      const p = createPanelLayout().snap('a', { x, y: 300 }, bounds, railOnly);
      const nowLeft = -p.origin.x;
      expect(nowLeft).toBeGreaterThanOrEqual(last - 1e-9);
      last = nowLeft;
    }
  });

  it('pulls a panel part of the way towards an edge within the magnet distance', () => {
    const layout = createPanelLayout();
    const p = layout.snap('a', { x: 12 + 40, y: 300 }, bounds, railOnly);
    expect(p.holdX).toBeUndefined();
    expect(p.origin.x).toBeLessThan(52);
    expect(p.origin.x).toBeGreaterThan(12);
  });

  it('is off when magnet is no larger than pull', () => {
    const layout = createPanelLayout({ metrics: { magnet: 24 } });
    expect(layout.snap('a', { x: 52, y: 300 }, bounds, railOnly).origin.x).toBe(52);
  });
});
