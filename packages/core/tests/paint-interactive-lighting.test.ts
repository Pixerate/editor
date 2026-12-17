import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIGHTING,
  DEFAULT_POINT_LIGHT,
  LIGHT_SLIDERS,
  PaintEditorController,
  ThickLightingWebGL,
  createPaintEditorToolProvider,
  extractLightEmitters,
  normalizeLighting,
} from '../src/paint-editor';
import { ToolRegistry } from '../src/tools/registry';
import { emptySurface, solidSurface } from '../src/raster/surface';
import type { PaintPixelLayer } from '../src/paint-editor/document';

function rgbFrom(img: { width: number; data: Uint8ClampedArray }, x: number, y: number): [number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

function luma(rgb: [number, number, number]): number {
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}

describe('interactive lighting, movable point light, and emissive casting', () => {
  it('omits point and emissiveCast when default so existing documents serialize unchanged', () => {
    const base = normalizeLighting({});
    expect(base).toEqual(DEFAULT_LIGHTING);
    expect('point' in base).toBe(false);
    expect('emissiveCast' in base).toBe(false);

    const c = new PaintEditorController({ width: 96, height: 96, wet: { kernel: 'wasm', threads: 0 } });
    const saved = c.toJSON();
    expect(saved.extensions?.lighting).toBeUndefined();
    expect(LIGHT_SLIDERS.some((s) => s.path === 'emissiveCast')).toBe(true);
  });

  it('point light shifts highlights and radial cast shadows cleanly, and clearing restores directional', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 } });
    c.setPaper({ color: '#1c1f26' });
    c.setLighting({ relief: 0.9 });
    c.paintStroke({
      brushId: 'heavy-mound',
      color: '#d4863e',
      seed: 7,
      points: [
        { x: 64, y: 64, pressure: 1 },
        { x: 66, y: 64, pressure: 1 },
      ],
    });
    const baseline = c.compositePixels().data.slice();

    // Point light top-left: illuminates top-left quadrant, casts shadow toward bottom-right
    c.setPointLight({ x: 24, y: 24, z: 65, color: '#fff2d8', intensity: 1.8, radius: 180 });
    const topLeftImg = c.compositePixels();
    const topLeftLit = topLeftImg.data.slice();
    const tlNear = luma(rgbFrom(topLeftImg, 50, 50));
    const brOpp = luma(rgbFrom(topLeftImg, 84, 84));

    // Point light bottom-right: reverses light & shadow directions
    c.setPointLight({ x: 104, y: 104, z: 65, color: '#d8eeff', intensity: 1.8, radius: 180 });
    const botRightImg = c.compositePixels();
    const botRightLit = botRightImg.data;
    const brNear = luma(rgbFrom(botRightImg, 84, 84));
    const tlOpp = luma(rgbFrom(botRightImg, 50, 50));

    expect(tlNear).toBeGreaterThan(tlOpp);
    expect(brNear).toBeGreaterThan(brOpp);

    let diffCount = 0;
    for (let i = 0; i < topLeftLit.length; i += 4) {
      if (topLeftLit[i] !== botRightLit[i] || topLeftLit[i + 2] !== botRightLit[i + 2]) diffCount++;
    }
    expect(diffCount).toBeGreaterThan(200);

    // Clearing restores exact directional composite
    c.clearPointLight();
    expect(c.getLighting().point).toBeUndefined();
    expect(c.compositePixels().data).toEqual(baseline);
  });

  it('extracts up to 16 deterministic emitters from visible light-paint layers', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 } });
    c.setPaper({ color: '#141820' });
    c.paintStroke({
      brushId: 'heavy-trowel',
      color: '#9e8870',
      seed: 5,
      points: [
        { x: 44, y: 78, pressure: 0.95 },
        { x: 78, y: 48, pressure: 0.95 },
      ],
    });
    expect(c.getLightEmitters().emitters).toEqual([]);

    const neon = c.addLayer({ name: 'Neon' });
    c.paintStroke({
      brushId: 'glow-gel',
      color: '#ff8822',
      seed: 12,
      points: [
        { x: 20, y: 22, pressure: 0.95 },
        { x: 34, y: 22, pressure: 0.95 },
      ],
    });
    c.paintStroke({
      brushId: 'neon-marker',
      color: '#22e5ff',
      seed: 19,
      points: [
        { x: 96, y: 104, pressure: 0.95 },
        { x: 108, y: 90, pressure: 0.95 },
      ],
    });

    const info1 = c.getLightEmitters();
    const info2 = c.getLightEmitters();
    expect(info1.emitters.length).toBeGreaterThanOrEqual(2);
    expect(info1.emitters.length).toBeLessThanOrEqual(16);
    expect(info1.emitters).toEqual(info2.emitters);
    expect(info1.emitters.every((e) => e.layerId === neon.id && /^#[0-9a-f]{6}$/.test(e.color))).toBe(true);

    // Hiding the light layer removes its emitters
    c.updateLayer(neon.id, { visible: false });
    expect(c.getLightEmitters().emitters).toEqual([]);
    c.updateLayer(neon.id, { visible: true });

    // Enabling emissiveCast relights thick ridges with coloured light
    const noEmissive = c.compositePixels().data.slice();
    c.setLighting({ emissiveCast: 1 });
    const withEmissive = c.compositePixels().data;
    let litDiff = 0;
    for (let i = 0; i < withEmissive.length; i += 4) {
      if (Math.abs(withEmissive[i] - noEmissive[i]) + Math.abs(withEmissive[i + 2] - noEmissive[i + 2]) > 4) litDiff++;
    }
    expect(litDiff).toBeGreaterThan(200);

    // Caps at MAX_LIGHT_EMITTERS (16) even across dense full-canvas light
    const fullColor = solidSurface(4, { x: 0, y: 0, width: 128, height: 128 }, 0xff_40_c0_ff);
    const fullLight = solidSurface(1, { x: 0, y: 0, width: 128, height: 128 }, 220);
    const capped = extractLightEmitters(128, 128, [{ layerId: '@x', surface: fullColor, light: fullLight, offset: { x: 0, y: 0 }, opacity: 1 }]);
    expect(capped.length).toBe(16);
    expect(extractLightEmitters(128, 128, [{ layerId: '@x', surface: fullColor, light: emptySurface(1), offset: { x: 0, y: 0 }, opacity: 1 }])).toEqual([]);
  }, 15000);

  it('persists point light and emissiveCast in saved JSON and reloads identically', () => {
    const c = new PaintEditorController({ width: 96, height: 96, wet: { kernel: 'wasm', threads: 0 } });
    c.setLighting({ azimuth: 90, elevation: 25, relief: 0.85, emissiveCast: 0.75 });
    c.setPointLight({ x: 30, y: 40, z: 72, color: '#aabbcc', intensity: 2.1, radius: 180 });
    const saved = c.toJSON();

    const reloaded = new PaintEditorController({ width: 16, height: 16, wet: { kernel: 'wasm', threads: 0 } });
    reloaded.loadJSON(saved);
    expect(reloaded.getLighting()).toEqual({
      azimuth: 90,
      elevation: 25,
      relief: 0.85,
      emissiveCast: 0.75,
      point: { x: 30, y: 40, z: 72, color: '#aabbcc', intensity: 2.1, radius: 180 },
    });
  });

  it('exposes set_point_light, clear_point_light, get_light_emitters and set_lighting.emissiveCast via ToolRegistry with hosted coordinate shifting', async () => {
    const c = new PaintEditorController({ width: 120, height: 120, wet: { kernel: 'wasm', threads: 0 } });
    c.addLayer({ name: 'Neon' });
    c.paintStroke({
      brushId: 'glow-gel',
      color: '#ff6622',
      points: [
        { x: 20, y: 20, pressure: 0.9 },
        { x: 40, y: 24, pressure: 0.9 },
      ],
    });
    const registry = new ToolRegistry();
    registry.register(createPaintEditorToolProvider(c, { origin: { x: 100, y: 200 } }));
    const parse = (r: { content: Array<{ text?: string }>; structuredContent?: unknown }) =>
      (r.structuredContent ?? JSON.parse(r.content[0].text!)) as Record<string, unknown>;

    const ptRaw = await registry.callTool('set_point_light', {
      x: 130,
      y: 240,
      z: 80,
      color: '#FFE0AA',
      intensity: 2,
      radius: 200,
    });
    expect(ptRaw.isError).not.toBe(true);
    const ptRes = parse(ptRaw) as { point: typeof DEFAULT_POINT_LIGHT };
    expect(c.getLighting().point).toEqual({ x: 30, y: 40, z: 80, color: '#ffe0aa', intensity: 2, radius: 200 });
    expect(ptRes.point.x).toBe(130);
    expect(ptRes.point.y).toBe(240);

    const emRes = parse(await registry.callTool('set_lighting', { emissiveCast: 0.8 })) as { emissiveCast: number; point: typeof DEFAULT_POINT_LIGHT };
    expect(emRes.emissiveCast).toBe(0.8);
    expect(emRes.point.x).toBe(130);

    const listRes = parse(await registry.callTool('get_light_emitters', {})) as {
      emissiveCast: number;
      point: typeof DEFAULT_POINT_LIGHT;
      emitters: Array<{ x: number; y: number }>;
    };
    expect(listRes.emissiveCast).toBe(0.8);
    expect(listRes.point.x).toBe(130);
    expect(listRes.emitters.length).toBeGreaterThan(0);
    expect(listRes.emitters[0].x).toBeGreaterThan(100);
    expect(listRes.emitters[0].y).toBeGreaterThan(200);

    const clrRes = parse(await registry.callTool('clear_point_light', {})) as { point?: unknown };
    expect(clrRes.point).toBeUndefined();
    expect(c.getLighting().point).toBeUndefined();

    // Validation errors surface actionable messages via JSON schema & controller validation
    const badZ = await registry.callTool('set_point_light', { x: 10, y: 10, z: 2 });
    expect(badZ.isError).toBe(true);
    expect(badZ.content[0].text).toMatch(/>= 12|out of range/);

    const badCol = await registry.callTool('set_point_light', { x: 10, y: 10, color: 'bad' });
    expect(badCol.isError).toBe(true);

    const badEm = await registry.callTool('set_lighting', { emissiveCast: 3 });
    expect(badEm.isError).toBe(true);

    expect(() => c.setPointLight({ z: 2 })).toThrow(/z 2 is out of range/);
    expect(() => c.setLighting({ emissiveCast: 3 })).toThrow(/emissiveCast 3 is out of range/);
    const active = c.getActiveLayer() as PaintPixelLayer;
    expect(active.type).toBe('pixel');
  });

  it('ThickLightingWebGL degrades gracefully without WebGL2 and caches textures on uniform relight', () => {
    const headLess = new ThickLightingWebGL({ context: () => null });
    expect(headLess.support().available).toBe(false);
    expect(headLess.upload(8, 8, new Uint8ClampedArray(256), new Uint8ClampedArray(64))).toBe(false);
    expect(headLess.render(DEFAULT_LIGHTING)).toBeNull();
    headLess.dispose();

    const calls: string[] = [];
    const mockGl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      TEXTURE_2D: 8,
      TEXTURE_MIN_FILTER: 9,
      TEXTURE_MAG_FILTER: 10,
      TEXTURE_WRAP_S: 11,
      TEXTURE_WRAP_T: 12,
      NEAREST: 13,
      CLAMP_TO_EDGE: 14,
      UNPACK_ALIGNMENT: 15,
      R8: 16,
      RED: 17,
      RGBA8: 18,
      RGBA: 19,
      UNSIGNED_BYTE: 20,
      FRAMEBUFFER: 21,
      RENDERBUFFER: 22,
      COLOR_ATTACHMENT0: 23,
      TEXTURE0: 24,
      TRIANGLE_STRIP: 25,
      isContextLost: () => false,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      deleteProgram: () => {},
      createVertexArray: () => ({}),
      bindVertexArray: () => {},
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      getUniformLocation: (_p: unknown, n: string) => ({ n }),
      createTexture: () => ({}),
      bindTexture: () => {},
      texParameteri: () => {},
      pixelStorei: () => {},
      texImage2D: () => {
        calls.push('texImage2D');
      },
      createFramebuffer: () => ({}),
      createRenderbuffer: () => ({}),
      bindFramebuffer: () => {},
      bindRenderbuffer: () => {},
      renderbufferStorage: () => {},
      framebufferRenderbuffer: () => {},
      viewport: () => {},
      useProgram: () => {},
      activeTexture: () => {},
      uniform1i: () => {},
      uniform1f: () => {},
      uniform2f: () => {},
      uniform3f: () => {},
      uniform4fv: () => {},
      drawArrays: () => {
        calls.push('drawArrays');
      },
      readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, out: Uint8Array) => {
        out.fill(128);
      },
      deleteVertexArray: () => {},
      deleteBuffer: () => {},
      deleteTexture: () => {},
      deleteFramebuffer: () => {},
      deleteRenderbuffer: () => {},
    } as unknown as WebGL2RenderingContext;

    const gpu = new ThickLightingWebGL({ context: () => mockGl });
    expect(gpu.support().available).toBe(true);
    const col = new Uint8ClampedArray(16 * 16 * 4);
    const h = new Uint8ClampedArray(16 * 16);
    expect(gpu.upload(16, 16, col, h)).toBe(true);
    expect(calls.filter((c) => c === 'texImage2D').length).toBe(2);

    const frame1 = gpu.render({ ...DEFAULT_LIGHTING, point: { ...DEFAULT_POINT_LIGHT, x: 4, y: 4 } });
    expect(frame1?.length).toBe(16 * 16 * 4);

    // Re-uploading the same buffer references does not re-upload textures on interactive light drag
    calls.length = 0;
    expect(gpu.upload(16, 16, col, h)).toBe(true);
    expect(calls.filter((c) => c === 'texImage2D').length).toBe(0);
    expect(gpu.renderToCanvas({ ...DEFAULT_LIGHTING, point: { ...DEFAULT_POINT_LIGHT, x: 12, y: 12 } })).toBe(true);
    expect(calls.filter((c) => c === 'drawArrays').length).toBe(1);
    gpu.dispose();
    expect(gpu.render(DEFAULT_LIGHTING)).toBeNull();
  });

  it('wires WebGL2 lighting into live compositeTiles with zero texture re-upload on drag while compositePixels stays CPU', () => {
    const calls: string[] = [];
    const mockGl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      FLOAT: 7,
      TEXTURE_2D: 8,
      TEXTURE_MIN_FILTER: 9,
      TEXTURE_MAG_FILTER: 10,
      TEXTURE_WRAP_S: 11,
      TEXTURE_WRAP_T: 12,
      NEAREST: 13,
      CLAMP_TO_EDGE: 14,
      UNPACK_ALIGNMENT: 15,
      R8: 16,
      RED: 17,
      RGBA8: 18,
      RGBA: 19,
      UNSIGNED_BYTE: 20,
      FRAMEBUFFER: 21,
      RENDERBUFFER: 22,
      COLOR_ATTACHMENT0: 23,
      TEXTURE0: 24,
      TRIANGLE_STRIP: 25,
      isContextLost: () => false,
      createShader: () => ({}),
      shaderSource: () => {},
      compileShader: () => {},
      getShaderParameter: () => true,
      getShaderInfoLog: () => '',
      deleteShader: () => {},
      createProgram: () => ({}),
      attachShader: () => {},
      linkProgram: () => {},
      getProgramParameter: () => true,
      getProgramInfoLog: () => '',
      deleteProgram: () => {},
      createVertexArray: () => ({}),
      bindVertexArray: () => {},
      createBuffer: () => ({}),
      bindBuffer: () => {},
      bufferData: () => {},
      getAttribLocation: () => 0,
      enableVertexAttribArray: () => {},
      vertexAttribPointer: () => {},
      getUniformLocation: (_p: unknown, n: string) => ({ n }),
      createTexture: () => ({}),
      bindTexture: () => {},
      texParameteri: () => {},
      pixelStorei: () => {},
      texImage2D: () => {
        calls.push('texImage2D');
      },
      createFramebuffer: () => ({}),
      createRenderbuffer: () => ({}),
      bindFramebuffer: () => {},
      bindRenderbuffer: () => {},
      renderbufferStorage: () => {},
      framebufferRenderbuffer: () => {},
      viewport: () => {},
      useProgram: () => {},
      activeTexture: () => {},
      uniform1i: () => {},
      uniform1f: () => {},
      uniform2f: () => {},
      uniform3f: () => {},
      uniform4fv: () => {},
      drawArrays: () => {
        calls.push('drawArrays');
      },
      readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, out: Uint8Array) => {
        out.fill(200);
      },
      deleteVertexArray: () => {},
      deleteBuffer: () => {},
      deleteTexture: () => {},
      deleteFramebuffer: () => {},
      deleteRenderbuffer: () => {},
    } as unknown as WebGL2RenderingContext;

    const gpu = new ThickLightingWebGL({ context: () => mockGl });
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 }, thickLightingGPU: gpu });
    c.paintStroke({
      brushId: 'heavy-mound',
      color: '#d4863e',
      seed: 7,
      points: [
        { x: 64, y: 64, pressure: 1 },
        { x: 70, y: 64, pressure: 1 },
      ],
    });
    c.setPointLight({ x: 32, y: 32, z: 72, color: '#fff2d8', intensity: 1.8, radius: 180 });
    c.compositeTiles({ x: 0, y: 0, width: 128, height: 128 }, () => {});
    expect(c.thickLightingGPUStatus.renderer).toBe('webgl2');
    const uploadsAfterFirst = calls.filter((x) => x === 'texImage2D').length;
    const drawsAfterFirst = calls.filter((x) => x === 'drawArrays').length;
    expect(uploadsAfterFirst).toBeGreaterThan(0);
    expect(drawsAfterFirst).toBe(1);

    calls.length = 0;
    for (let step = 1; step <= 3; step++) {
      c.setPointLight({ x: 32 + step * 16, y: 40 });
      c.compositeTiles({ x: 0, y: 0, width: 128, height: 128 }, () => {});
    }
    // Dragging point light updates uniforms only: 0 texture re-uploads and 3 GPU draws.
    expect(calls.filter((x) => x === 'texImage2D').length).toBe(0);
    expect(calls.filter((x) => x === 'drawArrays').length).toBe(3);

    calls.length = 0;
    c.compositePixels();
    expect(calls.length).toBe(0);
    c.dispose();
    gpu.dispose();
  });

  it('dims paper, flat thin layers, thick layers, and ferrofluid consistently outside point light radius', () => {
    const c = new PaintEditorController({ width: 256, height: 256, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 } });
    c.setPaper({ color: '#e6e6e6' });
    c.paintStroke({
      brushId: 'heavy-mound',
      color: '#d8d8d8',
      seed: 1,
      points: [
        { x: 210, y: 210, pressure: 1 },
        { x: 214, y: 210, pressure: 1 },
      ],
    });
    const flatLayer = c.addLayer({ name: 'FlatThin' });
    c.paintStroke({
      layerId: flatLayer.id,
      brushId: 'ink-pen',
      color: '#d8d8d8',
      seed: 2,
      points: [
        { x: 210, y: 128, pressure: 1 },
        { x: 216, y: 128, pressure: 1 },
      ],
    });
    const baseImg = c.compositePixels();
    const basePaper = luma(rgbFrom(baseImg, 220, 40));
    const baseFlat = luma(rgbFrom(baseImg, 212, 128));
    const baseThick = luma(rgbFrom(baseImg, 212, 210));

    c.setPointLight({ x: 20, y: 20, z: 60, color: '#ffffff', intensity: 1.5, radius: 70 });
    const litImg = c.compositePixels();
    const litPaper = luma(rgbFrom(litImg, 220, 40));
    const litFlat = luma(rgbFrom(litImg, 212, 128));
    const litThick = luma(rgbFrom(litImg, 212, 210));

    expect(litPaper).toBeLessThan(basePaper * 0.65);
    expect(litFlat).toBeLessThan(baseFlat * 0.65);
    expect(litThick).toBeLessThan(baseThick * 0.65);
    expect(Math.abs(litFlat / baseFlat - litPaper / basePaper)).toBeLessThan(0.15);

    const ferroLayer = c.addLayer({ name: 'Ferro' });
    c.paintStroke({
      layerId: ferroLayer.id,
      brushId: 'ferrofluid',
      color: '#888888',
      seed: 3,
      points: [
        { x: 30, y: 30, pressure: 1 },
        { x: 40, y: 30, pressure: 1 },
      ],
    });
    const ferroBright = luma(rgbFrom(c.compositePixels(), 35, 30));
    c.setPointLight({ x: 230, y: 230, z: 60, color: '#ffffff', intensity: 1.8, radius: 70 });
    const ferroDim = luma(rgbFrom(c.compositePixels(), 35, 30));
    expect(ferroBright).toBeGreaterThan(ferroDim);
  });

  it('expands dirty rectangles for local shadows (50 px) and emissive strokes (512 px)', () => {
    const c = new PaintEditorController({ width: 512, height: 512, wet: { kernel: 'wasm', threads: 0 } });
    c.setPointLight({ x: 100, y: 100 });
    const s1 = c.beginStroke({ brushId: 'heavy-mound', color: '#d4863e', seed: 4 });
    c.takeDirty();
    s1.push([
      { x: 256, y: 256, pressure: 1 },
      { x: 258, y: 256, pressure: 1 },
    ]);
    const ptDirty = c.takeDirty();
    expect(Array.isArray(ptDirty)).toBe(true);
    if (Array.isArray(ptDirty)) {
      const box = ptDirty[0];
      expect(box.x).toBeLessThanOrEqual(256 - 50);
      expect(box.x + box.width).toBeGreaterThanOrEqual(258 + 50);
    }
    s1.cancel();

    c.clearPointLight();
    c.setLighting({ emissiveCast: 1 });
    const s2 = c.beginStroke({ brushId: 'neon-marker', color: '#22e5ff', seed: 9 });
    c.takeDirty();
    s2.push([
      { x: 256, y: 256, pressure: 1 },
      { x: 260, y: 256, pressure: 1 },
    ]);
    const emDirty = c.takeDirty();
    expect(Array.isArray(emDirty)).toBe(true);
    if (Array.isArray(emDirty)) {
      const span = Math.max(...emDirty.map((r) => r.width));
      expect(span).toBeGreaterThanOrEqual(1024);
    }
    s2.cancel();
  });

  it('loads documents with invalid saved point.color leniently and logs a problem', () => {
    const c = new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'wasm', threads: 0 } });
    c.setPointLight({ x: 30, y: 32, color: '#336699' });
    const saved = c.toJSON() as { lighting: { point: { color: string } } } & Record<string, unknown>;
    saved.lighting.point.color = 'not-a-hex';

    const loaded = new PaintEditorController({ width: 16, height: 16, wet: { kernel: 'wasm', threads: 0 } });
    const res = loaded.loadJSON(saved as never);
    expect(res.some((p) => p.includes('lighting.point.color'))).toBe(true);
    expect(loaded.getLighting().point?.color).toBe(DEFAULT_POINT_LIGHT.color);
    expect(loaded.getLighting().point?.x).toBe(30);
  });

  it('includes open live light-paint strokes in extractSceneLightEmitters when view is true', () => {
    const c = new PaintEditorController({ width: 128, height: 128, wet: { kernel: 'wasm', threads: 0 } });
    c.setLighting({ emissiveCast: 1 });
    const s = c.beginStroke({ brushId: 'neon-marker', color: '#ff5500', seed: 11 });
    s.push([
      { x: 40, y: 40, pressure: 1 },
      { x: 60, y: 40, pressure: 1 },
    ]);
    expect(c.extractSceneLightEmitters(undefined, false)).toHaveLength(0);
    expect(c.extractSceneLightEmitters(undefined, true).length).toBeGreaterThan(0);
    s.cancel();
  });
});

/** A WebGL2 stand-in that records uploads, partial uploads, scissors and readbacks. */
function recordingGl(log: string[]): WebGL2RenderingContext {
  const n = (name: string) => () => {
    log.push(name);
  };
  const consts = ['VERTEX_SHADER', 'FRAGMENT_SHADER', 'COMPILE_STATUS', 'LINK_STATUS', 'ARRAY_BUFFER', 'STATIC_DRAW', 'FLOAT', 'TEXTURE_2D', 'TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER', 'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'NEAREST', 'CLAMP_TO_EDGE', 'UNPACK_ALIGNMENT', 'R8', 'RED', 'RGBA8', 'RGBA', 'UNSIGNED_BYTE', 'FRAMEBUFFER', 'RENDERBUFFER', 'COLOR_ATTACHMENT0', 'TEXTURE0', 'TEXTURE1', 'TEXTURE2', 'TEXTURE3', 'TRIANGLE_STRIP', 'SCISSOR_TEST'];
  const gl: Record<string, unknown> = Object.fromEntries(consts.map((k, i) => [k, i + 1]));
  Object.assign(gl, {
    isContextLost: () => false,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    getAttribLocation: () => 0,
    getUniformLocation: (_p: unknown, name: string) => ({ name }),
    texImage2D: (_t: number, _l: number, _f: number, w: number, h: number) => log.push(`texImage2D ${w}x${h}`),
    texSubImage2D: (_t: number, _l: number, _x: number, _y: number, w: number, h: number) => log.push(`texSubImage2D ${w}x${h}`),
    scissor: (_x: number, _y: number, w: number, h: number) => log.push(`scissor ${w}x${h}`),
    readPixels: (_x: number, _y: number, w: number, h: number, _f: number, _t: number, out: Uint8Array) => {
      log.push(`readPixels ${w}x${h}`);
      out.fill(180);
    },
    drawArrays: n('drawArrays'),
    deleteTexture: n('deleteTexture'),
  });
  for (const k of ['createShader', 'createProgram', 'createVertexArray', 'createBuffer', 'createTexture', 'createFramebuffer', 'createRenderbuffer']) gl[k] = () => ({});
  for (const k of ['shaderSource', 'compileShader', 'deleteShader', 'attachShader', 'linkProgram', 'deleteProgram', 'bindVertexArray', 'bindBuffer', 'bufferData', 'enableVertexAttribArray', 'vertexAttribPointer', 'bindTexture', 'texParameteri', 'pixelStorei', 'bindFramebuffer', 'bindRenderbuffer', 'renderbufferStorage', 'framebufferRenderbuffer', 'viewport', 'useProgram', 'activeTexture', 'uniform1i', 'uniform1f', 'uniform2f', 'uniform3f', 'uniform4fv', 'enable', 'disable', 'deleteVertexArray', 'deleteBuffer', 'deleteFramebuffer', 'deleteRenderbuffer']) gl[k] ??= () => {};
  return gl as unknown as WebGL2RenderingContext;
}

const ALL = { x: 0, y: 0, width: 1024, height: 512 };

describe('GPU lighting resources and incremental relighting', () => {
  const mound = (c: PaintEditorController, x: number, y: number, layerId?: string) =>
    c.paintStroke({ ...(layerId ? { layerId } : {}), brushId: 'heavy-mound', color: '#d4863e', seed: 3, points: [{ x, y, pressure: 1 }, { x: x + 6, y, pressure: 1 }] });

  it('keeps each editor’s layers in their own slots and frees them when a layer or editor goes away', () => {
    const gpu = new ThickLightingWebGL({ context: () => recordingGl([]) });
    const a = new PaintEditorController({ width: 256, height: 256, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 }, thickLightingGPU: gpu });
    const b = new PaintEditorController({ width: 256, height: 256, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 }, thickLightingGPU: gpu });
    // Same layer ids in both editors (one opened from the other): they must not share textures.
    b.loadJSON(a.toJSON());
    expect(b.document.activeLayerId).toBe(a.document.activeLayerId);
    for (const c of [a, b]) {
      mound(c, 64, 64);
      c.setPointLight({ x: 40, y: 40 });
      c.compositeTiles({ x: 0, y: 0, width: 256, height: 256 }, () => {});
    }
    expect(gpu.layerKeys('').length).toBe(2);

    const extra = a.addLayer({ name: 'Extra' });
    mound(a, 150, 150, extra.id);
    a.compositeTiles({ x: 0, y: 0, width: 256, height: 256 }, () => {});
    expect(gpu.layerKeys('').length).toBe(3);
    a.removeLayer(extra.id);
    a.compositeTiles({ x: 0, y: 0, width: 256, height: 256 }, () => {});
    expect(gpu.layerKeys('').length).toBe(2);

    a.dispose();
    expect(gpu.layerKeys('').length).toBe(1);
    b.dispose();
    expect(gpu.layerKeys('')).toEqual([]);
    gpu.dispose();
  });

  it('refuses layers past the GPU memory budget, so they light on the CPU', () => {
    const gpu = new ThickLightingWebGL({ context: () => recordingGl([]) });
    const big = new Uint8ClampedArray(4096 * 4096 * 4);
    const bigH = new Uint8ClampedArray(4096 * 4096);
    let accepted = 0;
    // The budget holds exactly three full 4096² layers.
    for (let i = 0; i < 4; i++) if (gpu.uploadLayer(`l${i}`, 'k', 4096, 4096, big, bigH)) accepted++;
    expect(accepted).toBe(3);
    expect(gpu.uploadRefusal).toMatch(/GPU lighting memory budget reached/);
    gpu.dropLayer('l0');
    expect(gpu.uploadLayer('l3', 'k', 4096, 4096, big, bigH)).toBe(true);
    gpu.dispose();
  });

  it('relights only what a stroke changed: partial upload and a region readback, not the whole layer', () => {
    const log: string[] = [];
    const gpu = new ThickLightingWebGL({ context: () => recordingGl(log) });
    const c = new PaintEditorController({ width: 1024, height: 512, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 }, thickLightingGPU: gpu });
    mound(c, 40, 40);
    mound(c, 980, 480);
    c.setPointLight({ x: 500, y: 250 });
    c.compositeTiles(ALL, () => {});
    const full = log.find((l) => l.startsWith('readPixels'))!;
    const [fw, fh] = full.slice('readPixels '.length).split('x').map(Number);
    expect(fw * fh).toBeGreaterThanOrEqual(1024 * 512);

    log.length = 0;
    mound(c, 600, 300);
    c.compositeTiles(ALL, () => {});
    expect(log.some((l) => l.startsWith('texImage2D'))).toBe(false);
    expect(log).toContain('texSubImage2D 256x256');
    const reads = log.filter((l) => l.startsWith('readPixels'));
    expect(reads.length).toBe(1);
    const [w, h] = reads[0]!.slice('readPixels '.length).split('x').map(Number);
    expect(w * h).toBeLessThan((fw * fh) / 4);

    // Moving the light relights everything again (uniforms only, no upload).
    log.length = 0;
    c.setPointLight({ x: 100, y: 100 });
    c.compositeTiles(ALL, () => {});
    expect(log.some((l) => l.startsWith('tex'))).toBe(false);
    expect(log).toContain(full);
    c.dispose();
    gpu.dispose();
  });

  it('recomposites every tile when the light emitters change, not just the grown dirty rect', () => {
    const c = new PaintEditorController({ width: 1536, height: 256, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 }, thickLightingGPU: false });
    // Tile 3 (x 768–1023) straddles the edge of the stroke's grown dirty rect (x ≥ ~880); the mound
    // sits in the part of it outside the rect.
    mound(c, 790, 120);
    c.setLighting({ emissiveCast: 1 });
    const rect = { x: 0, y: 0, width: 1536, height: 256 };
    // Without the paper, whose relighting would recomposite every tile anyway (a host drawing its own surface).
    const tile3 = (dirty: ReturnType<PaintEditorController['takeDirty']>) => {
      let t: Uint8ClampedArray | null = null;
      c.compositeTiles(rect, (tx, ty, d) => {
        if (tx === 3 && ty === 0) t = d.slice();
      }, { dirty, paper: false });
      return t!;
    };
    const before = tile3(c.takeDirty());
    // A live stroke of light paint, so the view gets dirty rectangles rather than 'all'.
    const s = c.beginStroke({ brushId: 'neon-marker', color: '#40c0ff', seed: 2 });
    s.push([{ x: 1400, y: 120, pressure: 1, t: 0 }, { x: 1480, y: 120, pressure: 1, t: 16 }]);
    const dirty = c.takeDirty();
    expect(dirty).not.toBe('all');
    const after = tile3(dirty);
    s.end();
    // The new emitter relights the mound (and all thick paint), so its tile must not stay as it was.
    let changed = 0;
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++;
    expect(changed).toBeGreaterThan(0);
  });

  it('converts a light stroke’s live light once per change, not on every step or read', () => {
    const c = new PaintEditorController({ width: 256, height: 256, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 } });
    const s = c.beginStroke({ brushId: 'neon-marker', color: '#40c0ff', seed: 2 });
    s.push([{ x: 40, y: 120, pressure: 1, t: 0 }, { x: 90, y: 120, pressure: 1, t: 16 }]);
    const first = s.currentLight();
    expect(first).not.toBeNull();
    expect(s.currentLight()).toBe(first);
    s.push([{ x: 140, y: 120, pressure: 1, t: 32 }]);
    const second = s.currentLight();
    expect(second).not.toBe(first);
    expect(s.currentLight()).toBe(second);
    s.end();
  });

  it('a point light at zero intensity changes nothing (sculpt shadows included)', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth', wet: { kernel: 'wasm', threads: 0 } });
    c.paintStroke({ brushId: 'heavy-mound', color: '#d4863e', seed: 5, brush: { impasto: { sculpt: 1 } }, points: [{ x: 50, y: 64, pressure: 1 }, { x: 80, y: 64, pressure: 1 }] });
    const before = c.compositePixels().data.slice();
    c.setPointLight({ x: 64, y: 64, intensity: 0 });
    expect(c.compositePixels().data).toEqual(before);
  });
});
