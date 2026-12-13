import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { IMAGE_BLEND_MODES, ImageEditorController } from '@pixerate/editor/image-editor';
import { BlendModePicker, LayerPanel } from '../src/image-editor';
import BlendActionsProbe from './fixtures/BlendActionsProbe.svelte';

let target: HTMLDivElement;
let component: Record<string, any> | null = null;

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as any;
  target = document.createElement('div');
  document.body.appendChild(target);
});

afterEach(() => {
  if (component) unmount(component);
  component = null;
  target.remove();
});

function setup(type: 'pixel' | 'group' = 'pixel') {
  const controller = new ImageEditorController();
  controller.setImageDimensions?.(40, 40);
  const id = type === 'group' ? controller.addGroup() : controller.addPixelLayer({ name: 'Logo' });
  controller.setActiveLayer(id);
  return { controller, id };
}

const summary = () => target.querySelector('button[data-blend-summary]') as HTMLButtonElement;
/** The summary's accessible name: its text, with no aria-label overriding it. */
const summaryName = () => summary().textContent!.replace(/\s+/g, ' ').trim();
const tile = (mode: string) => target.querySelector(`[data-blend-mode="${mode}"]`) as HTMLButtonElement;
function hover(el: Element, pointerType = 'mouse') {
  const e = new Event('pointerenter') as PointerEvent;
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  el.dispatchEvent(e);
  flushSync();
}

describe('BlendModePicker', () => {
  it('shows the layer’s mode closed, and every image blend mode once opened', () => {
    const { controller } = setup();
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    expect(summary().getAttribute('aria-expanded')).toBe('false');
    expect(summaryName()).toMatch(/^Blend mode: Normal /);
    expect(target.textContent).not.toContain('Blend Mode');
    summary().click();
    flushSync();
    expect(summary().getAttribute('aria-expanded')).toBe('true');
    expect(target.querySelectorAll('[data-blend-mode]').length).toBe(IMAGE_BLEND_MODES.length);
    expect(tile('pass-through')).toBeNull();
    expect(tile('normal').getAttribute('aria-pressed')).toBe('true');
  });

  it('sets the mode in one undo step and closes', () => {
    const { controller, id } = setup();
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    summary().click();
    flushSync();
    tile('multiply').click();
    flushSync();
    expect(controller.getLayer(id)?.blend).toBe('multiply');
    expect(summary().getAttribute('aria-expanded')).toBe('false');
    expect(summaryName()).toMatch(/^Blend mode: Multiply /);
    controller.undo();
    expect(controller.getLayer(id)?.blend).toBe('normal');
  });

  it('previews a hovered mode without history and restores it when the pointer leaves', () => {
    const { controller, id } = setup();
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    summary().click();
    flushSync();
    hover(tile('screen'));
    expect(controller.getLayer(id)?.blend).toBe('screen');
    // Touch and pen never preview.
    hover(tile('overlay'), 'touch');
    expect(controller.getLayer(id)?.blend).toBe('screen');
    target.querySelector('[role="group"][aria-label="Blend mode"]')!.dispatchEvent(new Event('pointerleave'));
    flushSync();
    expect(controller.getLayer(id)?.blend).toBe('normal');
    // Nothing was recorded: the last undo step is still adding the layer.
    controller.undo();
    expect(controller.getLayer(id)).toBeUndefined();
  });

  it('records only the chosen mode after a preview, so one undo goes back to the start', () => {
    const { controller, id } = setup();
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    summary().click();
    flushSync();
    hover(tile('screen'));
    hover(tile('difference'));
    tile('difference').click();
    flushSync();
    expect(controller.getLayer(id)?.blend).toBe('difference');
    controller.undo();
    expect(controller.getLayer(id)?.blend).toBe('normal');
  });

  it('restores a previewed mode when Escape closes it', () => {
    const { controller, id } = setup();
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    summary().click();
    flushSync();
    hover(tile('color'));
    tile('color').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    flushSync();
    expect(controller.getLayer(id)?.blend).toBe('normal');
    expect(summary().getAttribute('aria-expanded')).toBe('false');
  });

  it('offers Pass Through first for groups', () => {
    const { controller } = setup('group');
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    expect(summaryName()).toMatch(/^Blend mode: Pass Through /);
    summary().click();
    flushSync();
    const tiles = [...target.querySelectorAll('[data-blend-mode]')].map((el) => el.getAttribute('data-blend-mode'));
    expect(tiles[0]).toBe('pass-through');
    expect(tile('pass-through').getAttribute('aria-pressed')).toBe('true');
  });

  it('disables the tiles on a layer locked with all', () => {
    const { controller, id } = setup();
    controller.setLayerProperties(id, { locks: { all: true } });
    component = mount(LayerPanel, { target, props: { controller, panelId: 'properties' } });
    flushSync();
    summary().click();
    flushSync();
    expect(tile('multiply').disabled).toBe(true);
    hover(tile('multiply'));
    expect(controller.getLayer(id)?.blend).toBe('normal');
  });

  it('renders the host’s actions above the modes with the layer and a way to close', () => {
    const { controller, id } = setup();
    const onAction = vi.fn();
    component = mount(BlendActionsProbe, { target, props: { controller, onAction } });
    flushSync();
    summary().click();
    flushSync();
    const action = target.querySelector('[data-testid="host-blend-action"]') as HTMLButtonElement;
    expect(action).not.toBeNull();
    expect(target.querySelector('[role="group"][aria-label="Mix"]')).not.toBeNull();
    // The actions come before the mode tiles.
    expect(action.compareDocumentPosition(tile('normal')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    action.click();
    flushSync();
    expect(onAction).toHaveBeenCalledWith(id);
    expect(summary().getAttribute('aria-expanded')).toBe('false');
  });

  it('works on its own outside LayerPanel', () => {
    const { controller, id } = setup();
    component = mount(BlendModePicker, { target, props: { controller, layer: controller.getLayer(id)!, open: true } });
    flushSync();
    expect(summary().getAttribute('aria-expanded')).toBe('true');
    tile('luminosity').click();
    expect(controller.getLayer(id)?.blend).toBe('luminosity');
  });
});
