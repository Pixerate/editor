import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { colourshiftColour, parseHexColour, solveColourshift } from '../src/paint-editor/colourshift';
import { BRUSH_PRESETS, resolveBrush } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';

const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};

function setup() {
  const c = new PaintEditorController({ width: 32, height: 32 });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

describe('colourshift', () => {
  it('parses #rrggbb only', () => {
    expect(parseHexColour('#16A34a')).toEqual([22, 163, 74]);
    expect(parseHexColour('16a34a')).toBeNull();
    expect(parseHexColour('#fff')).toBeNull();
  });

  it('shifts the film colour with the angle and darkens over a dark base', () => {
    const face = colourshiftColour(605, 1.8, [17, 17, 17], 1);
    const grazing = colourshiftColour(605, 1.8, [17, 17, 17], 0.5);
    expect(face).not.toEqual(grazing);
    const overWhite = colourshiftColour(605, 1.8, [255, 255, 255], 1);
    expect(Math.min(...overWhite)).toBeGreaterThan(Math.max(...face) - 60);
  });

  it('solves a reachable pair close, and reports the colours it really shows', () => {
    const s = solveColourshift('#db2777', '#16a34a');
    expect(s.iridescence).toEqual({ thickness: 605, ior: 1.8 });
    expect(s.close).toBe(true);
    expect(s.face.wanted).toBe('#db2777');
    expect(s.face.shows).toBe('#b23899');
    expect(s.face.distance).toBe(55.9);
    // What it reports is what the film gives.
    const [r, g, b] = colourshiftColour(605, 1.8, [17, 17, 17], 0.5);
    expect(s.grazing.shows).toBe(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  });

  it('says when a pair is out of reach', () => {
    const s = solveColourshift('#ffffff', '#000000', '#000000');
    expect(s.close).toBe(false);
    expect(s.face.distance).toBeGreaterThan(60);
  });

  it('is the film the chameleon presets carry', () => {
    for (const [id, face, grazing] of [['chameleon-magenta-green', '#db2777', '#16a34a'], ['chameleon-copper-teal', '#b45309', '#0d9488'], ['chameleon-blue-gold', '#1d4ed8', '#ca8a04']] as const) {
      const preset = BRUSH_PRESETS.find((b) => b.id === id)!;
      const s = solveColourshift(face, grazing, '#111111');
      expect(resolveBrush(preset).iridescence, id).toEqual({ ...s.iridescence, pressureToThickness: 0 });
      expect(s.close, id).toBe(true);
    }
  });
});

describe('solve_colourshift', () => {
  it('solves through the registry and changes nothing', async () => {
    const { c, r } = setup();
    const before = c.document;
    const s = ok(await r.callTool('solve_colourshift', { face: '#b45309', grazing: '#0d9488' }));
    expect(s).toEqual(solveColourshift('#b45309', '#0d9488'));
    expect(s.base).toBe('#111111');
    expect(c.document).toBe(before);
    const tool = r.listTools().tools.find((t) => t.name === 'solve_colourshift')!;
    expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  it('refuses colours that are not #rrggbb and missing arguments', async () => {
    const { r } = setup();
    expect((await r.callTool('solve_colourshift', { face: 'green', grazing: '#0d9488' })).isError).toBe(true);
    expect((await r.callTool('solve_colourshift', { face: '#16a34a' })).isError).toBe(true);
    expect((await r.callTool('solve_colourshift', { face: '#16a34a', grazing: '#0d9488', base: '#fff' })).isError).toBe(true);
    expect(() => solveColourshift('#16a34a', 'purple')).toThrow('grazing "purple" is not a colour; use #rrggbb.');
  });
});
