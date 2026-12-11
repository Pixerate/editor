import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { PaintEditorController } from '@pixerate/editor/paint-editor';
import { pngDataUrl } from '@pixerate/editor/raster';
import { ColorPanel } from '../src/paint-editor';
import { stubBrushThumbnails } from './paint-thumbnails';

let target: HTMLDivElement;
let component: Record<string, any> | null = null;

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as any;
  stubBrushThumbnails();
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (component) unmount(component);
  component = null;
  target.remove();
  vi.restoreAllMocks();
});

const red = () => pngDataUrl(4, 4, new Uint8ClampedArray(64).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0)));

describe('image paint in the colour panel (Svelte)', () => {
  it('shows a preparing image as not ready, then ready, and changes its fit', () => {
    const c = new PaintEditorController({ width: 16, height: 8 });
    component = mount(ColorPanel, { target, props: { controller: c } });
    flushSync();
    expect(target.querySelector('[data-testid="image-paint-status"]')).toBeNull();
    c.prepareImageSource({ id: 'remix', name: 'Remix', progress: 0.5 });
    c.setImagePaint({ image: 'remix' });
    flushSync();
    const status = () => target.querySelector<HTMLElement>('[data-testid="image-paint-status"]')!;
    expect(status().getAttribute('data-state')).toBe('preparing');
    expect(status().textContent).toContain('Image paint: Remix — preparing 50%');
    expect(target.querySelector('[data-testid="paint-well"]')!.getAttribute('aria-label')).toBe('Image paint: Remix — preparing 50%');
    c.addImageSource({ id: 'remix', png: red() });
    flushSync();
    expect(status().getAttribute('data-state')).toBe('ready');
    const select = target.querySelector<HTMLSelectElement>('[aria-label="Image fit"]')!;
    select.value = 'stretch';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(c.getImagePaint()).toMatchObject({ fit: 'stretch' });
    c.setColor('#000000');
    flushSync();
    expect(target.querySelector('[data-testid="image-paint-status"]')).toBeNull();
  });
});
