// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PaintEditorController } from '@pixerate/editor/paint-editor';
import { pngDataUrl } from '@pixerate/editor/raster';
import { ColorPanel } from '../src/paint-editor';
import { stubBrushThumbnails } from './paint-thumbnails';

let container: HTMLDivElement;
let root: any;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLCanvasElement.prototype.getContext = (() => null) as any;
});
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  stubBrushThumbnails();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const red = () => pngDataUrl(4, 4, new Uint8ClampedArray(64).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0)));

describe('image paint in the colour panel (React)', () => {
  it('shows a preparing image as not ready, then ready, and changes its fit', () => {
    const c = new PaintEditorController({ width: 16, height: 8 });
    act(() => root.render(<ColorPanel controller={c} />));
    expect(container.querySelector('[data-testid="image-paint-status"]')).toBeNull();
    act(() => {
      c.prepareImageSource({ id: 'remix', name: 'Remix', progress: 0.5 });
      c.setImagePaint({ image: 'remix' });
    });
    const status = () => container.querySelector<HTMLElement>('[data-testid="image-paint-status"]')!;
    expect(status().getAttribute('data-state')).toBe('preparing');
    expect(status().textContent).toContain('Image paint: Remix — preparing 50%');
    expect(container.querySelector('[data-testid="paint-well"]')!.getAttribute('aria-label')).toBe('Image paint: Remix — preparing 50%');
    act(() => void c.addImageSource({ id: 'remix', png: red() }));
    expect(status().getAttribute('data-state')).toBe('ready');
    expect(status().textContent).toContain('Image paint: Remix');
    const select = container.querySelector<HTMLSelectElement>('[aria-label="Image fit"]')!;
    act(() => {
      select.value = 'stretch';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(c.getImagePaint()).toMatchObject({ fit: 'stretch' });
    act(() => void c.setColor('#000000'));
    expect(container.querySelector('[data-testid="image-paint-status"]')).toBeNull();
  });
});
