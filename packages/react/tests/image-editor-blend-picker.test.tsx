// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import React, { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BlendModePicker, type BlendModePickerProps } from '../src/image-editor';
import { IMAGE_BLEND_MODES, ImageEditorController } from '@pixerate/editor/image-editor';

let container: HTMLDivElement;
let root: any;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.HTMLCanvasElement.prototype.getContext = (() => null) as any;
});

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  container = document.getElementById('root') as HTMLDivElement;
  root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

/** Re-renders the picker with the controller's current layer, as a host panel does. */
function Host({ controller, id, ...rest }: Omit<BlendModePickerProps, 'layer'> & { id: string }) {
  const [, setTick] = useState(0);
  useEffect(() => controller.subscribe(() => setTick((n) => n + 1)), [controller]);
  const layer = controller.getLayer(id);
  return layer ? <BlendModePicker controller={controller} layer={layer} {...rest} /> : null;
}

function setup() {
  const controller = new ImageEditorController();
  controller.setImageDimensions?.(40, 40);
  const id = controller.addPixelLayer({ name: 'Logo' });
  return { controller, id };
}

const summary = () => container.querySelector('button[data-blend-summary]') as HTMLButtonElement;
/** The summary's accessible name: its text, with no aria-label overriding it. */
const summaryName = () => summary().textContent!.replace(/\s+/g, ' ').trim();
const tile = (mode: string) => container.querySelector(`[data-blend-mode="${mode}"]`) as HTMLButtonElement;
function pointer(type: 'pointerover' | 'pointerout', el: Element, pointerType = 'mouse') {
  const e = new MouseEvent(type, { bubbles: true, relatedTarget: null });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  act(() => {
    el.dispatchEvent(e);
  });
}

describe('BlendModePicker (React)', () => {
  it('opens to every image blend mode and sets one in one undo step', () => {
    const { controller, id } = setup();
    act(() => root.render(<Host controller={controller} id={id} />));
    expect(summaryName()).toMatch(/^Blend mode: Normal /);
    act(() => summary().click());
    expect(container.querySelectorAll('[data-blend-mode]').length).toBe(IMAGE_BLEND_MODES.length);
    act(() => tile('multiply').click());
    expect(controller.getLayer(id)?.blend).toBe('multiply');
    expect(summary().getAttribute('aria-expanded')).toBe('false');
    controller.undo();
    expect(controller.getLayer(id)?.blend).toBe('normal');
  });

  it('previews a hovered mode without history and restores it on leave', () => {
    const { controller, id } = setup();
    act(() => root.render(<Host controller={controller} id={id} defaultOpen />));
    pointer('pointerover', tile('screen'));
    expect(controller.getLayer(id)?.blend).toBe('screen');
    pointer('pointerout', tile('screen'));
    expect(controller.getLayer(id)?.blend).toBe('normal');
    controller.undo();
    expect(controller.getLayer(id)).toBeUndefined();
  });

  it('disables the tiles on a layer locked with all', () => {
    const { controller, id } = setup();
    controller.setLayerProperties(id, { locks: { all: true } });
    act(() => root.render(<Host controller={controller} id={id} defaultOpen />));
    expect(tile('multiply').disabled).toBe(true);
  });

  it('renders the host’s actions above the modes with the layer and close', () => {
    const { controller, id } = setup();
    const onAction = vi.fn();
    act(() =>
      root.render(
        <Host
          controller={controller}
          id={id}
          modesLabel="Mix"
          actions={({ layer, close }) => (
            <button type="button" data-testid="host-action" onClick={() => (onAction(layer.id), close())}>
              Fit it in
            </button>
          )}
        />,
      ),
    );
    act(() => summary().click());
    const action = container.querySelector('[data-testid="host-action"]') as HTMLButtonElement;
    expect(container.querySelector('[role="group"][aria-label="Mix"]')).not.toBeNull();
    expect(action.compareDocumentPosition(tile('normal')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => action.click());
    expect(onAction).toHaveBeenCalledWith(id);
    expect(summary().getAttribute('aria-expanded')).toBe('false');
  });
});
