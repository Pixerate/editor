// @vitest-environment jsdom
// The DOM must exist before react-dom loads, or range inputs never fire onChange.
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PaintEditorController, documentToScreen } from '@pixerate/editor/paint-editor';
import { createFakeStickerProvider } from '@pixerate/editor/stickers';
import { createBrushLibrary } from '@pixerate/editor/brushes';
import { BrushPanel, ColorPanel, EvolutionPanel, PaintCanvas, PaintEditor, PaintLayersPanel, PaperPanel, PaintToolbar, StickerPanel, SurfacePanel, StrokePanel, PathStrokePanel, WetPanel, usePaintDirector, usePaintEditor } from '../src/paint-editor';
import { stubBrushThumbnails } from './paint-thumbnails';

let container: HTMLDivElement;
let root: any;
let thumbnails: ReturnType<typeof stubBrushThumbnails>;
const win: any = window;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.HTMLCanvasElement.prototype.getContext = (() => null) as any;
});

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  container = document.getElementById('root') as HTMLDivElement;
  root = createRoot(container);
  thumbnails = stubBrushThumbnails();
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
});

const render = (el: React.ReactElement) => act(() => root.render(el));
const byText = (text: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
const click = (el: Element) => act(() => (el as HTMLElement).click());
function setValue(el: HTMLInputElement | HTMLSelectElement, value: string, commit = false) {
  const proto = el instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new win.Event(el instanceof win.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    if (commit) el.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
}
const pointer = (type: string, x: number, y: number, extra: Record<string, unknown> = {}) => {
  const e = new win.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
  Object.assign(e, { pointerId: 1, pointerType: 'mouse', pressure: 0.5, ...extra });
  return e;
};

describe('React paint editor', () => {
  it('usePaintEditor creates a controller and re-renders on changes', () => {
    let seen: ReturnType<typeof usePaintEditor> | null = null;
    const Probe = () => {
      seen = usePaintEditor({ width: 32, height: 16 });
      return <span>{seen.state.color}</span>;
    };
    render(<Probe />);
    expect(container.textContent).toBe('#1f2937');
    act(() => seen!.controller.setColor('#ff0000'));
    expect(container.textContent).toBe('#ff0000');
  });

  it('paints with the pointer on the canvas (one undo step) and reports refusals', () => {
    const c = new PaintEditorController({ width: 800, height: 600, paper: 'smooth' });
    let error: string | null = null;
    render(<PaintCanvas controller={c} fitOnMount={false} onError={(e) => (error = e)} />);
    const el = container.querySelector('[data-testid="paint-canvas"]')!;
    act(() => {
      el.dispatchEvent(pointer('pointerdown', 100, 100));
      el.dispatchEvent(pointer('pointermove', 150, 120));
      el.dispatchEvent(pointer('pointerup', 150, 120));
    });
    expect(c.getStrokes()).toHaveLength(1);
    expect(c.getStrokes()[0].points.map((p) => [p.x, p.y])).toEqual([[100, 100], [150, 120]]);
    expect(c.historyLabels().undo).toHaveLength(1);
    act(() => c.updateLayer(c.document.activeLayerId!, { locks: { pixels: true } }));
    act(() => el.dispatchEvent(pointer('pointerdown', 10, 10)));
    expect(error).toMatch(/locked/);
    expect(container.querySelector('[data-testid="paint-view-status"]')?.textContent).toBe('100% · 0°');
  });

  it('the toolbar drives tools, history, view and guides', () => {
    const c = new PaintEditorController({ width: 64, height: 64 });
    let tool = 'brush';
    const Host = () => {
      const [t, setT] = React.useState<any>('brush');
      tool = t;
      return <PaintToolbar controller={c} tool={t} onToolChange={setT} />;
    };
    render(<Host />);
    click(byText('Eyedropper'));
    expect(tool).toBe('eyedropper');
    act(() => void c.paintStroke({ points: [{ x: 5, y: 5 }] }));
    click(byText('Undo'));
    expect(c.getStrokes()).toHaveLength(0);
    click(byText('Mirror view'));
    expect(c.getState().view.mirror).toBe(true);
    click(container.querySelector('[aria-label="Rotate view right"]')!);
    expect(c.getState().view.rotation).toBe(15);
    setValue(container.querySelector('select[aria-label="Symmetry"]')!, 'kaleidoscope');
    expect(c.getState().guides.symmetry.mode).toBe('kaleidoscope');
    setValue(container.querySelector('input[aria-label="Kaleidoscope segments"]')!, '8');
    expect(c.getState().guides.symmetry.segments).toBe(8);
    click(byText('Perspective'));
    expect(c.getState().guides.perspective).toMatchObject({ enabled: true, points: [{ x: 32, y: 25.6 }] });
    setValue(container.querySelector('select[aria-label="Vanishing points"]')!, '2');
    expect(c.getState().guides.perspective.points).toHaveLength(2);
    click(byText('Right-handed'));
    expect(c.getState().hand).toBe('left');
  });

  it('the brush panel picks brushes and edits settings', async () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<BrushPanel controller={c} />);
    const charcoal = Array.from(container.querySelectorAll('[role="option"]')).find((o) => o.getAttribute('title')?.startsWith('Charcoal stick'))!;
    click(charcoal);
    expect(c.getState().brush.id).toBe('charcoal-stick');
    setValue(container.querySelector('input[aria-label="Size"]')!, '60');
    expect(c.getState().brush.tip.size).toBe(60);
    setValue(container.querySelector('input[aria-label="Grain"]')!, '0.3');
    expect(c.getState().brush.grain).toBe(0.3);
    setValue(container.querySelector('select[aria-label="Brush rotation"]')!, 'barrel');
    expect(c.getState().brush.rotation).toBe('barrel');
    setValue(container.querySelector('input[aria-label="Brush name"]')!, 'My Charcoal');
    click(byText('Save brush'));
    await vi.waitFor(() => expect(c.getUserBrushes().map((b) => b.id)).toEqual(['my-charcoal']));
    // Saved with the edits, as facets that keep the preset's variety.
    expect(c.getBrushSpec('my-charcoal')).toMatchObject({ name: 'My Charcoal', variety: 'charcoal', tip: { size: 60 }, behaviour: { grain: 0.3 }, dynamics: { rotation: 'barrel' } });
    await act(async () => {});
    // A preview of every brush in the library, the saved one included.
    const previewed = new Set(thumbnails.mock.calls.map(([id]) => id));
    expect(c.getState().brushes.map((b) => b.id).filter((id) => !previewed.has(id))).toEqual([]);
    expect(container.querySelectorAll('canvas[aria-label$=" thumbnail"]')).toHaveLength(c.getState().brushes.length);
  });

  it('the brush panel shows each engine\'s controls: blender, smudge, behaviour, brush gradient and load', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<BrushPanel controller={c} />);
    const pick = (name: string) => click(Array.from(container.querySelectorAll('[role="option"]')).find((o) => o.getAttribute('title')?.startsWith(name))!);
    const q = <T extends Element>(sel: string) => container.querySelector(sel) as unknown as T;
    // Dab brushes: blend menu (painterly modes included) and the behaviour section.
    setValue(q('select[aria-label="Brush blend"]'), 'watercolor');
    expect(c.getState().brush.tip.blend).toBe('watercolor');
    setValue(q('input[aria-label="Pick-up"]'), '0.4');
    expect(c.getState().brush.behavior.pickup).toBe(0.4);
    click(q('input[aria-label="Dirty brush"]'));
    expect(c.getState().brush.behavior.dirty).toBe(true);
    // The multi-colour brush is the brush's own gradient now.
    click(q('[data-testid="brush-gradient"] button[aria-pressed]'));
    expect(c.getState().brush.paint).toMatchObject({ type: 'gradient', stops: [{ color: 'paint' }, { color: 'secondary' }] });
    setValue(q('[data-testid="brush-gradient"] select[aria-label="Gradient follows"]'), 'across-tip');
    expect(c.getState().brush.paint?.map.by).toBe('across-tip');
    expect(c.getState().brush.behavior.multicolor.mode).toBe('tip');
    setValue(q('[data-testid="brush-gradient"] select[aria-label="Gradient follows"]'), 'random');
    expect(c.getState().brush.paint?.map).toEqual({ by: 'random', every: 1 });
    // Blender: strength, blend distance, mixing; no behaviour section.
    pick('Blender');
    expect(q('[data-testid="brush-engine"]')!.textContent).toContain('Blender');
    setValue(q('input[aria-label="Blend distance"]'), '0.6');
    expect(c.getState().brush.blender.distance).toBe(0.6);
    setValue(q('select[aria-label="Brush mixing"]'), 'rgb');
    expect(c.getState().brush.blender.mixing).toBe('rgb');
    expect(q('[data-testid="brush-gradient"]')).toBeNull();
    // Smudge with the pigment option.
    pick('Smudge');
    setValue(q('select[aria-label="Brush mixing"]'), 'pigment');
    expect(c.getState().brush.smudge.mixing).toBe('pigment');
    setValue(q('input[aria-label="Length"]'), '0.95');
    expect(c.getState().brush.smudge.length).toBe(0.95);
    // Mixer Brush: pick-up goes into the mixer settings; Load and Clean.
    pick('Mixer Brush');
    setValue(q('input[aria-label="Pick-up"]'), '0.8');
    expect(c.getState().brush.mixer.wet).toBe(0.8);
    click(byText('Load'));
    expect(c.getState().mixerLoad.reservoir).not.toBeNull();
    expect(q<HTMLElement>('[aria-label="Brush load"]').getAttribute('title')).toMatch(/^#/);
    click(byText('Clean'));
    expect(c.getState().mixerLoad.reservoir).toBeNull();
    // The eraser has no paint behaviour: only the paper grain.
    pick('Soft eraser');
    expect(q('input[aria-label="Pick-up"]')).toBeNull();
    expect(q('[data-testid="brush-engine"]')!.textContent).toContain('Grain');
  });

  it('the brush editor builds a highlighter-style brush from facets, saves it into a shared library, and paints with it', async () => {
    const library = createBrushLibrary();
    const c = new PaintEditorController({ width: 96, height: 48, brushLibrary: library });
    const other = new PaintEditorController({ width: 32, height: 32, brushLibrary: library });
    render(<BrushPanel controller={c} />);
    const q = <T extends Element>(sel: string) => container.querySelector(sel) as unknown as T;
    // The library is grouped by medium; the filter narrows it.
    expect([...container.querySelectorAll('[data-testid="brush-library"] [role="group"]')].map((g) => g.getAttribute('aria-label'))).toEqual(['Dry media', 'Ink', 'Paint', 'Spray', 'Other', 'Specialty', 'Tools']);
    setValue(q('input[aria-label="Find a brush"]'), 'highlighter');
    expect(container.querySelectorAll('[data-testid="brush-library"] [role="option"]')).toHaveLength(1);
    click(q('[data-testid="brush-library"] [role="option"]'));
    expect(c.getState().brush.id).toBe('highlighter');
    // The fields show the chosen brush, not the one before it.
    expect(q<HTMLInputElement>('input[aria-label="Brush variety"]').value).toBe('highlighter');
    // Facets of the preset, edited: a narrower tip, a pink default colour and a palette colour.
    expect(q('[data-testid="brush-editor"] canvas[aria-label="Brush preview"]')).not.toBeNull();
    expect([...container.querySelectorAll('[data-testid="brush-editor"] section')].map((s) => s.getAttribute('data-section'))).toEqual(['medium', 'shape', 'grain', 'marks', 'feel', 'behaviour', 'light', 'specialty', 'colour']);
    setValue(q('input[aria-label="Size"]'), '18');
    setValue(q('input[aria-label="Brush default colour"]'), '#ff6ec7');
    setValue(q('input[aria-label="Add a palette colour"]'), '#ffd1ec');
    expect(c.getBrushSpec()).toMatchObject({ variety: 'highlighter', tip: { size: 18, blend: 'multiply' }, colour: { default: '#ff6ec7' }, light: { spill: { radius: 0 } } });
    expect(c.getBrushSpec()!.colour!.palette).toContain('#ffd1ec');
    setValue(q('input[aria-label="Brush name"]'), 'Pink highlighter');
    await act(async () => {
      byText('Save brush').click();
      await c.whenBrushesLoaded();
    });
    await vi.waitFor(() => expect(c.getBrush('pink-highlighter')).toBeDefined());
    // The other editor on the same library has it, and paints with it.
    await other.whenBrushesLoaded();
    expect(other.getBrushSpec('pink-highlighter')).toMatchObject({ name: 'Pink highlighter', colour: { default: '#ff6ec7' } });
    other.setBrush({ id: 'pink-highlighter' });
    expect(other.paintStroke({ points: [{ x: 4, y: 16 }, { x: 28, y: 16 }], color: '#ff6ec7' }).dabs).toBeGreaterThan(0);
    // A tip of another shape changes the engine the brush paints with.
    setValue(q('select[aria-label="Brush tip"]'), 'bristle');
    expect(c.getState().brush.engine).toBe('bristle');
  });

  it('the brush editor sets default colours and light / dark pairs, and the panel can keep my colour', async () => {
    const c = new PaintEditorController({ width: 64, height: 32 });
    render(<BrushPanel controller={c} />);
    const q = <T extends Element>(sel: string) => container.querySelector(sel) as unknown as T;
    const choose = (name: string) => click([...container.querySelectorAll('[data-testid="brush-library"] [role="option"]')].find((o) => o.getAttribute('title')?.startsWith(name))!);
    choose('Highlighter');
    expect(c.getState().color).toBe('#fff200');
    // The brush's palette: one click paints with that colour.
    click(q('button[aria-label="Paint with #ff6ec7"]'));
    expect(c.getState().color).toBe('#ff6ec7');
    // A light / dark default: the toggle makes a pair, the dark picker sets its other side.
    click(q('input[aria-label="Brush default colour: light and dark"]'));
    setValue(q('input[aria-label="Brush default colour (dark)"]'), '#ffe066');
    expect(c.getBrushSpec()!.colour!.default).toEqual({ light: '#fff200', dark: '#ffe066' });
    click(byText('Add light / dark pair'));
    expect(c.getBrushSpec()!.colour!.palette!.at(-1)).toEqual({ light: '#334155', dark: '#e2e8f0' });
    setValue(q(`input[aria-label="Palette colour ${c.getBrushSpec()!.colour!.palette!.length} (dark)"]`), '#ffffff');
    expect(c.getBrushSpec()!.colour!.palette!.at(-1)).toEqual({ light: '#334155', dark: '#ffffff' });
    // Kept: choosing a brush with a default colour leaves mine.
    c.setColor('#123456');
    click(q('input[aria-label="Keep my colour"]'));
    expect(c.getState().colorLocked).toBe(true);
    choose('Ballpoint');
    expect(c.getState().color).toBe('#123456');
  });

  it('the mixing pad picks with a sample size, mixes measured parts and keeps pads', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    c.setColor('#1e40af');
    c.setSecondaryColor('#facc15');
    render(<ColorPanel controller={c} />);
    setValue(container.querySelector('input[aria-label="Second colour parts"]')!, '3');
    click(byText('Mix'));
    const mixed = c.getState().color;
    expect(mixed).not.toBe('#1e40af');
    expect(c.mixingPad.pick(180, 110, 0)).toBe(mixed);
    setValue(container.querySelector('select[aria-label="Pick sample size"]')!, '9');
    setValue(container.querySelector('input[aria-label="Pad name"]')!, 'Greens');
    click(byText('Keep pad'));
    expect(c.listMixingPads()).toEqual([{ id: 'pad1', name: 'Greens' }]);
    act(() => c.clearMixingPad());
    click(byText('Greens'));
    expect(c.mixingPad.pick(180, 110, 0)).toBe(mixed);
    click(container.querySelector('button[aria-label="Remove Greens"]')!);
    expect(c.listMixingPads()).toEqual([]);
  });

  it('gradient paint: the colour panel toggles it, edits stops and the mapping, and keeps it as a swatch', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    c.setColor('#1d4ed8');
    c.setSecondaryColor('#facc15');
    render(<ColorPanel controller={c} mixingPad={false} />);
    click(byText('Gradient'));
    expect(c.getState().paint).toMatchObject({ type: 'gradient', map: { by: 'distance' } });
    const editor = container.querySelector('[data-testid="paint-gradient-editor"]')!;
    expect(editor).not.toBeNull();
    expect((container.querySelector('[data-testid="paint-well"]') as HTMLElement).style.background).toContain('linear-gradient');
    // A third stop from the ramp, then its colour and position.
    const ramp = container.querySelector('[data-testid="paint-gradient-ramp"]') as HTMLElement;
    act(() => ramp.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0 })));
    expect((c.getState().paint as { stops: unknown[] }).stops).toHaveLength(3);
    setValue(container.querySelector('select[aria-label="Stop colour source"]')!, 'color');
    setValue(container.querySelector('input[aria-label="Stop colour"]')!, '#ff0000');
    setValue(container.querySelector('input[aria-label="Stop position"]')!, '40');
    const g = c.getState().paint as { stops: { offset: number; color: string }[] };
    expect(g.stops.find((s) => s.color === '#ff0000')?.offset).toBe(0.4);
    setValue(container.querySelector('select[aria-label="Gradient follows"]')!, 'pressure');
    expect(c.getState().paint).toMatchObject({ map: { by: 'pressure' } });
    setValue(container.querySelector('select[aria-label="Gradient mixing"]')!, 'oklab');
    expect(c.getState().paint).toMatchObject({ space: 'oklab' });
    click(container.querySelector('button[aria-label="Add swatch"]')!);
    const swatch = c.getState().swatches.at(-1)!;
    expect(swatch.paint?.map.by).toBe('pressure');
    click(byText('Gradient'));
    expect(c.getState().paint.type).toBe('color');
    const swatches = container.querySelectorAll('[aria-label="Swatches"] [role="option"]');
    click(swatches[swatches.length - 1]);
    expect(c.getState().paint.type).toBe('gradient');
  });

  it('the paper panel sets presets and commits sliders on release (one undo step)', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<PaperPanel controller={c} />);
    click(container.querySelector('[role="option"][title="Gesso panel"]')!);
    expect(c.document.paper.preset).toBe('gesso');
    const depth = container.querySelector('input[aria-label="Grain depth"]') as HTMLInputElement;
    setValue(depth, '0.6');
    setValue(depth, '0.8');
    expect(c.document.paper.depth).toBe(0.35);
    setValue(depth, '0.9', true);
    expect(c.document.paper.depth).toBe(0.9);
    expect(c.historyLabels().undo).toEqual(['Paper', 'Paper']);
  });

  it('the surface panel puts the painting on a surface and tunes what it sets (#966)', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<SurfacePanel controller={c} />);
    expect([...container.querySelector('[aria-label="Strange grounds surfaces"]')!.querySelectorAll('[role="option"]')].map((b) => b.textContent)).toEqual(['Whirl card', 'Hall of mirrors', 'Waxed board', 'Patchy gesso']);
    const board = [...container.querySelectorAll('[role="option"]')].find((b) => b.textContent === 'Blacklight board')!;
    click(board);
    expect(c.getUvLight().on).toBe(true);
    expect(container.querySelector('[data-testid="surface-name"]')!.textContent).toBe('Blacklight board');
    const glow = container.querySelector('input[aria-label="UV glow"]') as HTMLInputElement;
    expect(container.querySelector('input[aria-label="Age (years)"]')).toBeNull();
    setValue(glow, '0.5', true);
    expect(c.getUvLight().strength).toBe(0.5);
    expect(c.document.paper.color).toBe('#16151c');
    expect(c.historyLabels().undo).toEqual(['Surface', 'Surface']);
  });

  it('the colour panel sets colours from harmonies and swatches, and mixes on the pad', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    c.setColor('#ff0000');
    render(<ColorPanel controller={c} />);
    const harmonyChips = container.querySelector('[aria-label="Harmony colours"]')!.querySelectorAll('button[aria-label^="Use"]');
    expect(harmonyChips).toHaveLength(2);
    click(harmonyChips[1]);
    expect(c.getState().color).toBe('#00ff00');
    click(byText('RGB'));
    setValue(container.querySelector('select[aria-label="Harmony"]')!, 'triadic');
    expect(container.querySelector('[aria-label="Harmony colours"]')!.querySelectorAll('button[aria-label^="Use"]')).toHaveLength(3);
    click(container.querySelector('[role="option"][aria-label="Lemon yellow"]')!);
    expect(c.getState().color).toBe('#f3d23a');
    const n = c.getState().swatches.length;
    click(container.querySelector('button[aria-label="Add swatch"]')!);
    expect(c.getState().swatches).toHaveLength(n + 1);
    const pad = container.querySelector('[aria-label="Mixing pad"]')!;
    act(() => {
      pad.dispatchEvent(pointer('pointerdown', 50, 50));
      pad.dispatchEvent(pointer('pointermove', 120, 60));
      pad.dispatchEvent(pointer('pointerup', 120, 60));
    });
    expect(c.getState().mixingPadVersion).toBe(1);
    act(() => void c.setColor('#000000'));
    click(byText('Pick'));
    act(() => pad.dispatchEvent(pointer('pointerdown', 80, 54)));
    // The pad holds the yellow it was painted with.
    expect(c.getState().color).toBe('#f3d23a');
  });

  it('the layers panel marks layers whose light / dark paint keeps its colours or is being replayed for the scheme', async () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    const INK = { light: '#1e3a8a', dark: '#bfdbfe' };
    const line = (y: number) => [{ x: 2, y, pressure: 0.8 }, { x: 30, y, pressure: 0.8 }];
    const kept = c.getActiveLayer()!.id;
    c.paintStroke({ points: line(6), brushId: 'ink-pen', color: INK, seed: 1 });
    const top = c.addLayer({ name: 'Top' }).id;
    c.paintStroke({ points: line(12), brushId: 'ink-pen', color: '#111111', seed: 2 });
    c.mergeDown(top);
    const replayed = c.addLayer({ name: 'Replayed' }).id;
    c.paintStroke({ points: line(20), brushId: 'ink-pen', color: INK, seed: 3 });
    render(<PaintLayersPanel controller={c} />);
    expect(container.querySelector('[data-testid="paint-layer-scheme-kept"]')).toBeNull();
    act(() => c.setColorScheme('dark'));
    expect(container.querySelector('[data-testid="paint-layer-scheme-kept"]')?.getAttribute('title')).toMatch(/Merge down/);
    expect(container.querySelector('[data-testid="paint-layer-scheme-building"]')).not.toBeNull();
    await act(async () => void (await c.colorSchemeViewReady()));
    expect(container.querySelector('[data-testid="paint-layer-scheme-building"]')).toBeNull();
    expect(c.colorSchemeView().layers.map((l) => [l.layerId, l.view])).toEqual([
      [replayed, 'replay'],
      [kept, 'kept'],
    ]);
    c.dispose();
  });

  it('the layers panel adds, renames, reorders and changes layers', () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<PaintLayersPanel controller={c} />);
    click(byText('New layer'));
    expect(c.listLayers()).toHaveLength(2);
    const name = container.querySelector('[role="treeitem"][aria-selected="true"] span.truncate')!;
    act(() => name.dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true })));
    const input = container.querySelector('input[aria-label="Layer name"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, 'Ink');
      input.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
    });
    expect(c.listLayers()[0].name).toBe('Ink');
    click(container.querySelector('button[aria-label="Move layer down"]')!);
    expect(c.listLayers()[1].name).toBe('Ink');
    setValue(container.querySelector('select[aria-label="Layer blend"]')!, 'multiply');
    expect(c.listLayers().find((l) => l.name === 'Ink')?.blend).toBe('multiply');
    const blendSelect = container.querySelector('select[aria-label="Layer blend"]')!;
    expect(Array.from(blendSelect.querySelectorAll('optgroup')).map((g) => g.getAttribute('label'))).toEqual(['Standard', 'Paint']);
    expect(Array.from(blendSelect.querySelectorAll('optgroup[label="Paint"] option')).map((o) => o.getAttribute('value'))).toEqual(['pigment', 'watercolor', 'tint', 'highlight', 'shadow']);
    setValue(blendSelect, 'watercolor');
    expect(c.listLayers().find((l) => l.name === 'Ink')?.blend).toBe('watercolor');
    click(byText('Lock pixels'));
    expect(c.listLayers().find((l) => l.name === 'Ink')?.locks.pixels).toBe(true);
    click(container.querySelector('button[aria-label="Hide Ink"]')!);
    expect(c.listLayers().find((l) => l.name === 'Ink')?.visible).toBe(false);
  });

  it('PaintEditor composes the panels with tabs', () => {
    const c = new PaintEditorController({ width: 64, height: 64 });
    render(<PaintEditor controller={c} />);
    expect(container.querySelector('[data-testid="paint-toolbar"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="brush-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="color-panel"]')).not.toBeNull();
    click(byText('Paper'));
    expect(container.querySelector('[data-testid="paper-panel"]')).not.toBeNull();
    click(byText('Layers'));
    expect(container.querySelector('[data-testid="paint-layers-panel"]')).not.toBeNull();
  });

  it('usePaintDirector paints agent strokes live with a cursor drawn through the view', async () => {
    const controller = new PaintEditorController({ width: 200, height: 100 });
    let made: ReturnType<typeof usePaintDirector> | null = null;
    const Host = () => {
      made = usePaintDirector(controller, { speed: Infinity, linger: 0 });
      return <PaintEditor controller={controller} presence={made.presence} />;
    };
    render(<Host />);
    const { presence, director } = made!;
    act(() => presence.set({ id: 'agent', name: 'Agent', x: 50, y: 25, message: 'Sky first' }));
    const cursor = container.querySelector('[data-paint-presence] [data-actor="agent"]') as HTMLElement;
    expect(cursor.textContent).toBe('Sky first');
    const s = controller.getState();
    const at = documentToScreen(s.view, s.document.canvas, { width: 800, height: 600 }, 50, 25);
    expect(parseFloat(cursor.style.left)).toBeCloseTo(at.x, 3);
    expect(parseFloat(cursor.style.top)).toBeCloseTo(at.y, 3);
    act(() => presence.remove('agent'));
    let results: Awaited<ReturnType<typeof director.perform>> = [];
    await act(async () => {
      results = await director.perform({ id: 'agent' }, [{ kind: 'stroke', stroke: { points: [{ x: 10, y: 10 }, { x: 150, y: 80 }] } }]);
    });
    expect(results[0]).toMatchObject({ ok: true, result: { strokeId: 's1' } });
    expect(controller.getStrokes()).toHaveLength(1);
    // linger 0 keeps the cursor where the stroke ended.
    expect(container.querySelector('[data-paint-presence] [data-actor="agent"]')).not.toBeNull();
  });

  it('hiddenPresenceActors leaves out the cursors a host draws itself', () => {
    const controller = new PaintEditorController({ width: 200, height: 100 });
    let made: ReturnType<typeof usePaintDirector> | null = null;
    const Host = () => {
      made = usePaintDirector(controller, { speed: Infinity, linger: 0 });
      return <PaintEditor controller={controller} presence={made.presence} hiddenPresenceActors={['pixie']} />;
    };
    render(<Host />);
    act(() => {
      made!.presence.set({ id: 'pixie', name: 'Pixie', x: 50, y: 25 });
      made!.presence.set({ id: 'agent', name: 'Agent', x: 80, y: 40 });
    });
    expect(container.querySelector('[data-paint-presence] [data-actor="pixie"]')).toBeNull();
    expect(container.querySelector('[data-paint-presence] [data-actor="agent"]')).not.toBeNull();
  });

  it('WetPanel shows wet paint and dries, pauses, tilts and tunes it; the brush panel picks the wet tool', async () => {
    const c = new PaintEditorController({ width: 300, height: 200, wet: { kernel: 'typescript' } });
    render(
      <>
        <WetPanel controller={c} />
        <BrushPanel controller={c} />
        <PaintCanvas controller={c} fitOnMount={false} />
      </>
    );
    const status = () => container.querySelector('[data-testid="wet-status"]')!.textContent;
    expect(status()).toBe('Dry');
    act(() => {
      c.paintStroke({ points: [{ x: 50, y: 100 }, { x: 200, y: 100 }], brushId: 'watercolor-round', color: '#1d4ed8' });
    });
    expect(status()).toBe('Wet');
    click(byText('Pause'));
    expect(c.getState().wet.paused).toBe(true);
    expect(status()).toBe('Wet (paused)');
    expect(container.querySelector('[data-testid="paint-water-overlay"]')).toBeNull();
    click(byText('Water'));
    expect(container.querySelector('[data-testid="paint-water-overlay"]')).not.toBeNull();
    setValue(container.querySelector('[data-testid="wet-layer"] input[aria-label="Granulation"]') as HTMLInputElement, '0.9', true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(c.wetLayerInfo().params.granulation).toBe(0.9);
    setValue(container.querySelector('input[aria-label="Tilt"]') as HTMLInputElement, '40', true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(c.getState().wet.tilt.angle).toBe(40);
    await act(async () => {
      byText('Dry now').click();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(status()).toBe('Dry');
    // The wet tools are tool brushes: switch one to another.
    act(() => {
      c.setBrush({ id: 'add-water' });
    });
    const tool = container.querySelector('select[aria-label="Brush tool"]') as HTMLSelectElement;
    expect(tool.value).toBe('water');
    setValue(tool, 'blot');
    expect(c.getState().brush.wet.tool).toBe('blot');
    expect(container.querySelector('input[aria-label="Strength"]')).not.toBeNull();
    // Engine B: force the CPU, then let the GPU run again (there is none in jsdom: the reason shows).
    const engine = () => container.querySelector('[data-testid="wet-engine"]')!.textContent;
    await act(async () => {
      setValue(container.querySelector('select[aria-label="Wet engine"]') as HTMLSelectElement, 'off');
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(c.getState().wet.gpu).toBe('off');
    expect(engine()).toBe('CPU only (GPU off).');
    await act(async () => {
      setValue(container.querySelector('select[aria-label="Wet engine"]') as HTMLSelectElement, 'auto');
      await c.setWetEngine({});
    });
    expect(c.getState().wet.gpu).toBe('auto');
    expect(engine()).toMatch(/no WebGPU/);
    c.dispose();
  });

  it('thick paint and oil controls: impasto tool, wet medium, instant dry and the light', () => {
    const c = new PaintEditorController({ width: 300, height: 200, wet: { kernel: 'typescript' } });
    render(
      <>
        <BrushPanel controller={c} />
        <PaperPanel controller={c} />
        <WetPanel controller={c} />
      </>
    );
    act(() => {
      c.setBrush({ id: 'impasto-brush' });
    });
    const tool = container.querySelector('select[aria-label="Impasto tool"]') as HTMLSelectElement;
    expect(tool.value).toBe('brush');
    setValue(tool, 'knife');
    expect(c.getState().brush.impasto.tool).toBe('knife');
    expect(container.querySelector('input[aria-label="Thickness"]')).not.toBeNull();
    act(() => {
      c.setBrush({ id: 'oil-round' });
    });
    const medium = container.querySelector('select[aria-label="Wet medium"]') as HTMLSelectElement;
    expect(medium.value).toBe('oil');
    setValue(medium, 'gouache');
    expect(c.getState().brush.wet.medium).toBe('gouache');
    click(byText('Instant dry'));
    expect(c.getState().wet.instantDry).toBe(true);
    setValue(container.querySelector('[data-testid="light-panel"] input[aria-label="Light height"]') as HTMLInputElement, '20');
    expect(c.getLighting().elevation).toBe(20);
    act(() => {
      c.setBrush({ id: 'impasto-brush' });
      c.paintStroke({ points: [{ x: 20, y: 50 }, { x: 200, y: 50 }] });
    });
    expect(c.reliefOf()).not.toBeNull();
    click(byText('Flatten relief'));
    expect(c.reliefOf()).toBeNull();
  });

  it('the toolbar exports a time-lapse and a PNG repainted at twice the size', async () => {
    const c = new PaintEditorController({ width: 120, height: 80 });
    c.paintStroke({ points: [{ x: 10, y: 40 }, { x: 110, y: 40 }], brushId: 'soft-pastel' });
    const downloads: string[] = [];
    (win.URL as any).createObjectURL = () => 'blob:x';
    (win.URL as any).revokeObjectURL = () => {};
    const click = win.HTMLAnchorElement.prototype.click;
    win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    };
    render(<PaintToolbar controller={c} tool="brush" onToolChange={() => {}} />);
    await act(async () => {
      byText('Time-lapse').click();
      for (let i = 0; i < 50 && downloads.length < 1; i++) await new Promise((r) => setTimeout(r, 20));
    });
    expect(downloads).toContain('painting-timelapse.zip');
    expect(container.querySelector('[data-testid="paint-replay-status"]')!.textContent).toMatch(/frames/);
    await act(async () => {
      byText('PNG 2×').click();
      for (let i = 0; i < 50 && downloads.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    });
    expect(downloads).toContain('painting@2x.png');
    win.HTMLAnchorElement.prototype.click = click;
  });

  it('procedural, bristle and sticker controls, stencils in the toolbar, and the sticker panel', async () => {
    const c = new PaintEditorController({ width: 300, height: 200 });
    render(
      <>
        <PaintToolbar controller={c} tool="brush" onToolChange={() => {}} />
        <BrushPanel controller={c} />
        <PaintCanvas controller={c} fitOnMount={false} />
        <StickerPanel controller={c} />
      </>
    );
    act(() => {
      c.setBrush({ id: 'hair-strands' });
    });
    setValue(container.querySelector('select[aria-label="Particle kind"]') as HTMLSelectElement, 'orbit');
    expect(c.getState().brush.particle.kind).toBe('orbit');
    setValue(container.querySelector('select[aria-label="Particle render"]') as HTMLSelectElement, 'sequence');
    expect(c.getState().brush.particle.render).toBe('sequence');
    // Textured dots (sequence beads) on a stamp tip, then ribbons and waves.
    setValue(container.querySelector('select[aria-label="Brush tip"]') as HTMLSelectElement, 'stamp');
    click(container.querySelector('[aria-label="Brush stamps"] button[aria-pressed="false"]')!);
    expect(c.getState().brush.particle.dotTextures).toHaveLength(1);
    setValue(container.querySelector('select[aria-label="Dot texture order"]') as HTMLSelectElement, 'random');
    setValue(container.querySelector('select[aria-label="Dot rotation"]') as HTMLSelectElement, 'follow');
    expect(c.getState().brush.particle).toMatchObject({ dotTextureOrder: 'random', dotRotation: 'follow' });
    setValue(container.querySelector('select[aria-label="Particle render"]') as HTMLSelectElement, 'ribbon');
    setValue(container.querySelector('select[aria-label="Ribbon pairs"]') as HTMLSelectElement, 'first-last');
    expect(c.getState().brush.particle.ribbonPairs).toBe('first-last');
    expect(container.querySelector('input[aria-label="Wave"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Ribbon fill"]')).not.toBeNull();
    act(() => {
      c.setBrush({ id: 'bristle-round' });
    });
    expect(container.querySelector('input[aria-label="Splay"]')).not.toBeNull();
    act(() => {
      c.setBrush({ id: 'sticker-stars' });
    });
    // The picker lists the sticker library (the editor's own stamps here) once its first page lands.
    await act(async () => {});
    click(container.querySelector('[aria-label="Sticker stamps"] button[aria-pressed="false"]')!);
    expect(c.getState().brush.sticker.stamps.length).toBe(3);
    expect(c.getState().brush.sticker.stamps.every((r) => r.startsWith('editor:'))).toBe(true);
    // Searching narrows the list.
    await act(async () => setValue(container.querySelector('input[aria-label="Search sticker stamps"]') as HTMLInputElement, 'heart'));
    await act(async () => {});
    expect([...container.querySelectorAll('[aria-label="Sticker stamps"] button')].map((b) => b.textContent)).toEqual(['Heart']);
    click(byText('Ruler'));
    expect(c.listStencils()[0].kind).toBe('ruler');
    expect(container.querySelectorAll('svg line[stroke="#fbbf24"]').length).toBeGreaterThan(0);
    click(byText('Clear stencils'));
    expect(c.listStencils()).toHaveLength(0);
    act(() => {
      c.paintStroke({ points: [{ x: 20, y: 100 }, { x: 280, y: 100 }] });
    });
    const list = container.querySelectorAll('[data-testid="sticker-panel"] [role="option"]');
    expect(list.length).toBe(c.listStickers().length);
    click(list[0]);
    click(byText('Delete'));
    expect(c.listStickers().length).toBe(list.length - 1);
  });

  it('picks stickers from a host library: brush stamps by category, and restickering a placed sticker', async () => {
    const c = new PaintEditorController({ width: 300, height: 200, stickers: createFakeStickerProvider() });
    render(
      <>
        <BrushPanel controller={c} />
        <StickerPanel controller={c} />
      </>
    );
    act(() => void c.setBrush({ id: 'sticker-stars' }));
    await act(async () => {});
    setValue(container.querySelector('select[aria-label="Sticker category"]') as HTMLSelectElement, 'food');
    await act(async () => {});
    const names = [...container.querySelectorAll('[aria-label="Sticker stamps"] button')].map((b) => b.textContent);
    expect(names).toEqual(['Apple', 'Pear', 'Cherry', 'Lemon', 'Grape']);
    click(byText('Apple'));
    expect(c.getState().brush.sticker.stamps).toContain('fake:fruit-apple');
    await act(async () => void (await c.prepareStickers(['fake:fruit-apple'])));
    act(() => void c.addLayer());
    const [placed] = c.addStickers(undefined, [{ ref: 'fake:fruit-apple', x: 60, y: 60, size: 40 }]);
    act(() => c.selectSticker(placed.id));
    await act(async () => {});
    const art = container.querySelector('[aria-label="Sticker art"]')!;
    const pear = [...art.querySelectorAll('button')].find((b) => b.textContent === 'Pear')!;
    await act(async () => click(pear));
    await act(async () => {});
    expect(c.listStickers()[0].ref).toBe('fake:fruit-pear');
  });

  it('the sticker panel follows the canvas pick, moves a sticker by X/Y, and the canvas outlines it', () => {
    const c = new PaintEditorController({ width: 300, height: 200 });
    const tools: string[] = [];
    render(
      <>
        <PaintToolbar controller={c} tool="brush" onToolChange={(t) => tools.push(t)} />
        <PaintCanvas controller={c} fitOnMount={false} />
        <StickerPanel controller={c} />
      </>
    );
    click(byText('Stickers'));
    expect(tools).toEqual(['sticker']);
    let placed!: { id: string };
    act(() => {
      [placed] = c.addStickers(undefined, [{ stamp: 'heart', x: 60, y: 50 }, { stamp: 'star', x: 200, y: 120 }]);
      c.selectSticker(placed.id);
    });
    expect(container.querySelector('[data-testid="sticker-panel"] [aria-selected="true"]')).not.toBeNull();
    expect(container.querySelectorAll('svg line[stroke="#818cf8"]').length).toBe(4);
    const x = container.querySelector('input[aria-label="Sticker x"]') as HTMLInputElement;
    expect(x.value).toBe('60');
    act(() => {
      x.value = '90';
      x.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
    });
    expect(c.listStickers()[0]).toMatchObject({ x: 90, y: 50 });
    expect(c.getState().undoLabel).toBe('Edit sticker');
  });
});

describe('stroke layers', () => {
  it('adds a stroke layer, picks and edits strokes in the stroke panel, outlines the pick and rasterizes', () => {
    const c = new PaintEditorController({ width: 300, height: 200 });
    const tools: string[] = [];
    render(
      <>
        <PaintToolbar controller={c} tool="brush" onToolChange={(t) => tools.push(t)} />
        <PaintLayersPanel controller={c} />
        <PaintCanvas controller={c} fitOnMount={false} />
        <StrokePanel controller={c} />
      </>
    );
    expect(container.querySelector('[data-testid="stroke-panel"]')).toBeNull();
    click(byText('New stroke layer'));
    expect(container.querySelector('[aria-label="Stroke layer"]')).not.toBeNull();
    click(byText('Select stroke'));
    expect(tools).toEqual(['stroke']);
    act(() => {
      c.paintStroke({ points: [{ x: 20, y: 60 }, { x: 260, y: 60 }], brushId: 'ink-pen', color: '#2563eb' });
      c.paintStroke({ points: [{ x: 20, y: 120 }, { x: 260, y: 120 }], brushId: 'ink-pen', color: '#dc2626' });
    });
    const options = container.querySelectorAll('[data-testid="stroke-panel"] [role="option"]');
    expect(options).toHaveLength(2);
    click(options[0]);
    const [a, b] = c.listLiveStrokes();
    expect(c.getState().selectedStroke).toBe(a.id);
    expect(container.querySelectorAll('svg line[stroke="#818cf8"]').length).toBe(4);
    setValue(container.querySelector('select[aria-label="Stroke brush"]') as HTMLSelectElement, 'pencil-hb');
    expect(c.listLiveStrokes()[0].brush.id).toBe('pencil-hb');
    expect(container.querySelector('select[aria-label="Stroke brush"] option[value="eraser-soft"]')).not.toBeNull();
    expect(container.querySelector('select[aria-label="Stroke brush"] option[value="smudge"]')).toBeNull();
    click(byText('New seed'));
    expect(c.listLiveStrokes()[0].seed).toBe(a.seed + 1);
    click(container.querySelector('[aria-label="Move stroke up"]')!);
    expect(c.listLiveStrokes().map((s) => s.id)).toEqual([b.id, a.id]);
    click(Array.from(container.querySelectorAll('[data-testid="stroke-edit"] button')).find((x) => x.textContent?.trim() === 'Delete')!);
    expect(c.listLiveStrokes().map((s) => s.id)).toEqual([b.id]);
    click(byText('Rasterize'));
    expect(container.querySelector('[data-testid="stroke-panel"]')).toBeNull();
    expect(c.getState().undoLabel).toBe('Rasterize stroke layer');
  });

  it('lists a pixel layer’s strokes since it was last flattened, editable, without Rasterize (#902)', () => {
    const c = new PaintEditorController({ width: 300, height: 200 });
    render(<StrokePanel controller={c} />);
    expect(container.querySelector('[data-testid="stroke-panel"]')).toBeNull();
    act(() => {
      c.paintStroke({ points: [{ x: 20, y: 60 }, { x: 260, y: 60 }], brushId: 'ink-pen', color: '#2563eb' });
      c.paintStroke({ points: [{ x: 20, y: 120 }, { x: 260, y: 120 }], brushId: 'ink-pen', color: '#dc2626' });
    });
    expect(container.querySelector('[data-testid="stroke-panel"]')?.textContent).toContain('Editable strokes (2)');
    expect(byText('Rasterize')).toBeUndefined();
    click(container.querySelectorAll('[data-testid="stroke-panel"] [role="option"]')[1]);
    click(byText('New seed'));
    const b = c.editableStrokes()![1];
    expect(c.getStrokes()[1].seed).toBe(b.seed);
    act(() => {
      c.paintStroke({ points: [{ x: 100, y: 30 }, { x: 110, y: 90 }, { x: 100, y: 150 }], brushId: 'smudge' });
    });
    expect(container.querySelector('[data-testid="stroke-panel"]')).toBeNull();
  });
});

describe('light paint', () => {
  it('the brush panel has Light (and Rim, Clarity for impasto), and the layers panel shows, spills and clears light', () => {
    const c = new PaintEditorController({ width: 120, height: 80 });
    render(
      <>
        <BrushPanel controller={c} />
        <PaintLayersPanel controller={c} />
      </>
    );
    act(() => void c.setBrush({ id: 'neon-marker' }));
    expect(container.querySelector('input[aria-label="Light"]')).not.toBeNull();
    click(container.querySelector('input[aria-label="Light follows pressure"]')!);
    expect(c.getState().brush.light.pressure).toBe(true);
    act(() => void c.setBrush({ id: 'glow-gel' }));
    expect(container.querySelector('input[aria-label="Rim"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Clarity"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="layer-light"]')).toBeNull();
    act(() => void c.paintStroke({ brushId: 'neon-marker', points: [{ x: 10, y: 40 }, { x: 110, y: 40 }] }));
    expect(container.querySelector('[data-testid="layer-light"]')).not.toBeNull();
    setValue(container.querySelector('input[aria-label="Light spill radius"]') as HTMLInputElement, '60');
    expect(c.lightOf().spill.radius).toBe(60);
    click(byText('Clear light'));
    expect(c.lightOf().hasLight).toBe(false);
    expect(container.querySelector('[data-testid="layer-light"]')).toBeNull();
    // The layer style section (the image editor's panel): add a glow, then remove it.
    const fx = container.querySelector('[data-testid="paint-layer-effects"]')!;
    setValue(fx.querySelector('select[aria-label="Add style"]') as HTMLSelectElement, 'outer-glow');
    const id = c.getActiveLayer()!.id;
    expect(c.getLayerEffects(id).items.map((e) => e.kind)).toEqual(['outer-glow']);
    click(fx.querySelector('button[aria-label^="Remove "]')!);
    expect(c.getLayerEffects(id).items).toHaveLength(0);
  });
});


describe('wet light paint and backlit paper', () => {
  it('wet paint brushes get the Light slider; the paper panel sets the backlight and its colour', () => {
    const c = new PaintEditorController({ width: 120, height: 80 });
    render(
      <>
        <BrushPanel controller={c} />
        <PaperPanel controller={c} />
      </>
    );
    act(() => void c.setBrush({ id: 'glow-wash' }));
    expect(container.querySelector('input[aria-label="Light"]')).not.toBeNull();
    act(() => void c.setBrush({ id: 'add-water' }));
    expect(container.querySelector('input[aria-label="Light"]')).toBeNull();
    click(container.querySelector('[role="option"][title="Stained glass (backlit)"]')!);
    expect(c.document.paper).toMatchObject({ preset: 'stained-glass', backlight: 0.8 });
    setValue(container.querySelector('input[aria-label="Backlight"]') as HTMLInputElement, '0.4', true);
    expect(c.document.paper.backlight).toBe(0.4);
    setValue(container.querySelector('input[aria-label="Backlight colour"]') as HTMLInputElement, '#ffccaa', true);
    expect(c.document.paper.backlightColor).toBe('#ffccaa');
  });
});

describe('React PathStrokePanel', () => {
  it('brushes pasted SVG path data with a taper, one undo step, and shows errors', () => {
    const c = new PaintEditorController({ width: 120, height: 80 });
    render(<PathStrokePanel controller={c} />);
    const area = container.querySelector('textarea[aria-label="SVG path data"]') as HTMLTextAreaElement;
    const brushButton = byText('Brush path');
    expect(brushButton.disabled).toBe(true);
    act(() => {
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'M 10 40 L 110 40');
      area.dispatchEvent(new win.Event('input', { bubbles: true }));
    });
    setValue(container.querySelector('select[aria-label="Pressure along the path"]') as HTMLSelectElement, 'both');
    click(byText('Brush path'));
    expect(c.getStrokes().length).toBe(1);
    expect(c.getStrokes()[0].points[0].pressure).toBeCloseTo(0.2, 2);
    expect(c.getState().undoLabel).toMatch(/path stroke/);
    act(() => {
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'M 5 5');
      area.dispatchEvent(new win.Event('input', { bubbles: true }));
    });
    click(byText('Brush path'));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('no segments to brush');
    expect(c.getStrokes().length).toBe(1);
  });

  it('the brush panel imports a Procreate brush pack into the library', async () => {
    const c = new PaintEditorController({ width: 32, height: 32 });
    render(<BrushPanel controller={c} />);
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Import brushes"]')!;
    expect(input.accept).toContain('.brushset');
    const bytes = readFileSync(`${__dirname}/../../core/tests/fixtures/brush-packs/test-set.brushset`);
    Object.defineProperty(input, 'files', { value: [new File([bytes], 'Test set.brushset')], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    });
    expect((await c.brushLibrary.list({ source: 'user' })).map((e) => e.brush.id)).toEqual(['test-set-dry-ink', 'test-set-soft-round']);
    expect((await c.brushLibrary.listSources()).length).toBe(3);
  });

  it('EvolutionPanel breeds variants, crosses two proposals, exports a contact sheet, and accepts one in one undo step', () => {
    const c = new PaintEditorController({ width: 96, height: 72 });
    c.paintStroke({
      brushId: 'ink-pen',
      color: '#2563eb',
      points: [
        { x: 16, y: 20, pressure: 0.5 },
        { x: 64, y: 44, pressure: 0.8 },
      ],
    });
    render(<EvolutionPanel controller={c} />);
    setValue(container.querySelector('input[aria-label="Variant count"]') as HTMLInputElement, '2', true);
    click(byText('Breed strokes'));
    expect(c.proposals.getState().proposals).toHaveLength(2);
    expect(container.querySelectorAll('[data-testid^="evolution-variant-"]')).toHaveLength(2);

    click(byText('Contact sheet'));
    expect(container.querySelector('[data-testid="evolution-contact-sheet"]')).not.toBeNull();

    const variantChips = Array.from(container.querySelectorAll('[data-testid^="evolution-variant-"] button[aria-pressed]'));
    click(variantChips[0]!);
    click(variantChips[1]!);
    click(byText('Cross over (2)'));
    expect(c.proposals.getState().proposals).toHaveLength(4);

    const layersBefore = c.document.layers.length;
    click(byText('Accept'));
    expect(c.document.layers.length).toBe(layersBefore + 1);
  });
});
