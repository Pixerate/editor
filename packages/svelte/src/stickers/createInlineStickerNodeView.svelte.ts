import { mount, unmount, type Component } from "svelte";
import type { InlineStickerViewMount, InlineStickerViewState } from "@pixerate/editor";

/**
 * The `nodeView` for the core `inlineSticker` node, mounting `component` inside each
 * inline `<span data-type="sticker">`:
 * `InlineSticker.configure({ nodeView: createSvelteInlineStickerNodeView(MySticker) })`.
 * The component receives `view` (`InlineStickerViewState`).
 */
export function createSvelteInlineStickerNodeView(
  component: Component<{ view: InlineStickerViewState }>,
): InlineStickerViewMount {
  return (dom, state) => {
    let current = $state.raw(state);
    const instance = mount(component, {
      target: dom,
      props: {
        get view() {
          return current;
        },
      },
    });
    return {
      update: (next) => {
        current = next;
      },
      destroy: () => void unmount(instance),
    };
  };
}
