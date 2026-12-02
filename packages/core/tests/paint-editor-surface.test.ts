import { describe, expect, it } from 'vitest';
import {
  PaintEditorController,
  PaintEditorError,
  PAPER_LIBRARY,
  SURFACE_FAMILIES,
  SURFACE_GROUPINGS,
  SURFACE_LIBRARY,
  createPaintEditorToolProvider,
  normalizeSurface,
  surfaceOfPaper,
} from '../src/paint-editor';
import { ToolRegistry } from '../src/tools/registry';

const editor = () => new PaintEditorController({ width: 48, height: 32, paper: 'cold-pressed' });

function setup() {
  const c = editor();
  const r = new ToolRegistry();
  r.register(createPaintEditorToolProvider(c), { prefix: false });
  return { c, r };
}

const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;

describe('surface catalog (#959)', () => {
  it('has a grounded surface for every paper, and groupings for every family', () => {
    const grounded = SURFACE_LIBRARY.filter((s) => s.family === 'grounded');
    expect(grounded.map((s) => s.id)).toEqual(PAPER_LIBRARY.map((p) => p.preset));
    for (const s of SURFACE_LIBRARY) {
      expect(s.tier).toBeGreaterThanOrEqual(1);
      expect(PAPER_LIBRARY.some((p) => p.preset === s.paper)).toBe(true);
      expect(s.description.length).toBeGreaterThan(0);
    }
    expect(new Set(SURFACE_LIBRARY.map((s) => s.id)).size).toBe(SURFACE_LIBRARY.length);
    expect(SURFACE_GROUPINGS.flatMap((g) => g.families)).toEqual([...SURFACE_FAMILIES]);
    expect(SURFACE_GROUPINGS.map((g) => g.tier)).toEqual([1, 2, 3, 4]);
  });
});

describe('normalizeSurface (#967)', () => {
  it('needs an id and fills the rest from the catalog or the family', () => {
    expect(normalizeSurface(null)).toBeNull();
    expect(normalizeSurface('gesso')).toBeNull();
    expect(normalizeSurface({ name: 'No id' })).toBeNull();
    expect(normalizeSurface({ id: '   ' })).toBeNull();
    expect(normalizeSurface({ id: 'x'.repeat(65) })).toBeNull();
    expect(normalizeSurface({ id: 'gesso' })).toEqual({ id: 'gesso', name: 'Gesso panel', family: 'grounded', tier: 1 });
    expect(normalizeSurface({ id: 'host-ground', family: 'time' })).toEqual({ id: 'host-ground', name: 'host-ground', family: 'time', tier: 4 });
    expect(normalizeSurface({ id: 'cotton-canvas', family: 'strange', tier: 9 })).toEqual({ id: 'cotton-canvas', name: 'Cotton canvas', family: 'grounded', tier: 1 });
  });

  it('keeps rule settings it does not know, but never prototype keys', () => {
    const s = normalizeSurface(JSON.parse('{"id":"magnet-slab","family":"field","tier":2,"strength":0.5,"poles":[{"x":1,"y":2}],"__proto__":{"polluted":true},"skip":null}'))!;
    expect(s).toEqual({ id: 'magnet-slab', name: 'magnet-slab', family: 'field', tier: 2, strength: 0.5, poles: [{ x: 1, y: 2 }], skip: null });
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
    expect((s as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('PaintEditorController surfaces (#967)', () => {
  it('reads the paper as a grounded surface until one is chosen', () => {
    const c = editor();
    expect(c.getSurface().surface).toEqual(surfaceOfPaper(c.document.paper));
    expect(c.document.surface).toBeUndefined();
  });

  it('sets the paper and the surface as one undo step', () => {
    const c = editor();
    c.setPaper({ offset: { x: 5, y: 7 } });
    const r = c.setSurface({ id: 'gesso', name: ' Studio panel ' });
    expect(r.surface).toEqual({ id: 'gesso', name: 'Studio panel', family: 'grounded', tier: 1 });
    expect(r.paper.preset).toBe('gesso');
    expect(r.paper.offset).toEqual({ x: 5, y: 7 });
    expect(c.historyLabels().undo.at(-1)).toBe('Surface');
    c.undo();
    expect(c.document.paper.preset).toBe('cold-pressed');
    expect(c.document.surface).toBeUndefined();
    c.redo();
    expect(c.document.surface?.name).toBe('Studio panel');
  });

  it('refuses unknown surfaces and blank names without changing anything', () => {
    const c = editor();
    const before = c.document;
    expect(() => c.setSurface({ id: 'nope' })).toThrow(PaintEditorError);
    expect(() => c.setSurface({ id: 'nope' })).toThrow(/Unknown surface "nope". Call list_surfaces/);
    expect(() => c.setSurface({ id: 'gesso', name: '  ' })).toThrow(/Surface name must be 1..120 characters/);
    expect(c.document).toBe(before);
  });

  it('leaves a grounded surface when the paper changes, keeps it for a new sheet', () => {
    const c = editor();
    c.setSurface({ id: 'fine-linen', name: 'Linen' });
    c.newCanvas({ width: 20, height: 20 });
    expect(c.document.surface?.name).toBe('Linen');
    c.setPaper({ depth: 0.1 });
    expect(c.document.surface).toBeUndefined();
    expect(c.getSurface().surface).toMatchObject({ id: 'fine-linen', name: 'Fine linen', family: 'grounded' });
    c.setSurface({ id: 'gesso' });
    c.newCanvas({ paper: 'smooth' });
    expect(c.document.surface).toBeUndefined();
  });

  it('keeps a surface of another family, with its rule settings, through set_paper, save and load', () => {
    const c = editor();
    const json = c.toJSON() as Record<string, unknown>;
    expect(json.surface).toBeUndefined();
    const problems = c.loadJSON({ ...json, surface: { id: 'magnet-slab', family: 'field', strength: 0.5 } });
    expect(problems).toEqual([]);
    c.setPaper({ preset: 'smooth' });
    expect(c.document.surface).toEqual({ id: 'magnet-slab', name: 'magnet-slab', family: 'field', tier: 2, strength: 0.5 });
    const saved = c.toJSON() as Record<string, unknown>;
    expect(saved.surface).toEqual({ id: 'magnet-slab', name: 'magnet-slab', family: 'field', tier: 2, strength: 0.5 });
    const d = editor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(saved)))).toEqual([]);
    expect(d.getSurface().surface).toEqual(c.getSurface().surface);
  });

  it('reports a saved surface without an id and loads the paper alone', () => {
    const c = editor();
    const problems = c.loadJSON({ ...(c.toJSON() as Record<string, unknown>), surface: { name: 'No id' } });
    expect(problems).toEqual(['surface has no usable id; the painting is on its paper alone.']);
    expect(c.document.surface).toBeUndefined();
    expect((c.toJSON() as Record<string, unknown>).surface).toBeUndefined();
  });
});

describe('surface tools', () => {
  it('lists, reads and sets the surface, closing the loop', async () => {
    const { c, r } = setup();
    const list = ok(await r.callTool('list_surfaces', {}));
    expect(list.surfaces.map((s: { id: string }) => s.id)).toContain('gesso');
    expect(list.families).toEqual(['grounded', 'field', 'rule', 'time']);
    expect(list.groupings[0]).toEqual({ id: 'grounded', label: 'Papers and panels', tier: 1, families: ['grounded'] });
    expect(ok(await r.callTool('get_surface', {})).surface).toEqual({ id: 'cold-pressed', name: 'Cold pressed watercolour', family: 'grounded', tier: 1 });
    const set = ok(await r.callTool('set_surface', { id: list.surfaces.find((s: { id: string }) => s.id === 'gesso').id }));
    expect(set.surface).toEqual({ id: 'gesso', name: 'Gesso panel', family: 'grounded', tier: 1 });
    expect(set.paper).toEqual(c.getSurface().paper);
    expect(ok(await r.callTool('get_surface', {}))).toEqual(set);
  });

  it('fails usefully on bad input', async () => {
    const { r } = setup();
    const unknown = await r.callTool('set_surface', { id: 'nope' });
    expect(unknown.isError).toBe(true);
    expect(errorText(unknown)).toMatch(/Unknown surface "nope"/);
    expect((await r.callTool('set_surface', {})).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', paper: 'smooth' })).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', name: '' })).isError).toBe(true);
  });
});
