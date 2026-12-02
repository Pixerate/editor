import React from 'react';
import { createRoot } from 'react-dom/client';
import type { InlineStickerViewMount, InlineStickerViewState } from '@pixerate/editor';

export interface InlineStickerNodeProps {
  /** What the editor's `inlineSticker` node passes (see `InlineStickerViewState`). */
  state: InlineStickerViewState;
}

/**
 * The `nodeView` for the core `inlineSticker` node, drawing `component` inside each
 * inline `<span data-type="sticker">` in its own React root:
 * `InlineSticker.configure({ nodeView: createReactInlineStickerNodeView(MySticker) })`.
 * Works with any TipTap editor (it does not need `EditorContent`); app context does not reach it.
 */
export function createReactInlineStickerNodeView(
  component: React.ComponentType<InlineStickerNodeProps>,
): InlineStickerViewMount {
  const Component = component;
  return (dom, state) => {
    const root = createRoot(dom);
    let latest = state;
    let scheduled = false;
    let destroyed = false;
    // ProseMirror creates and updates node views inside other renders (e.g. while
    // `EditorContent` mounts), where rendering another root is an error: render in a microtask.
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!destroyed) root.render(<Component state={latest} />);
      });
    };
    schedule();
    return {
      update: (next) => {
        latest = next;
        schedule();
      },
      destroy: () => {
        destroyed = true;
        queueMicrotask(() => root.unmount());
      },
    };
  };
}
