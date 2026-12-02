import { describe, it, expect, afterEach } from "vitest";
import { flushSync } from "svelte";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { InlineSticker } from "@pixerate/editor";
import { createSvelteInlineStickerNodeView } from "../src";
import InlineStickerProbe from "./fixtures/InlineStickerProbe.svelte";

let editor: Editor | null = null;
let element: HTMLDivElement;

afterEach(() => {
  editor?.destroy();
  editor = null;
  element?.remove();
});

describe("Svelte inline sticker node view", () => {
  it("mounts the component inside <span data-type=sticker> and follows attribute changes", () => {
    element = document.createElement("div");
    document.body.appendChild(element);
    editor = new Editor({
      element,
      extensions: [
        StarterKit,
        InlineSticker.configure({
          size: 24,
          nodeView: createSvelteInlineStickerNodeView(InlineStickerProbe),
        }),
      ],
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "inlineSticker",
                attrs: {
                  id: "slop-machine-slop-bucket",
                  shortcode: ":slop-machine-slop-bucket:",
                  label: "Slop Bucket",
                },
              },
            ],
          },
        ],
      },
    });
    flushSync();
    const probe = () => element.querySelector(".probe-sticker") as HTMLElement;
    expect(probe().dataset.id).toBe("slop-machine-slop-bucket");
    expect(probe().dataset.size).toBe("24");
    expect(probe().textContent).toBe("Slop Bucket");

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, "id", "slop-machine-sparkle"));
    flushSync();
    expect(probe().dataset.id).toBe("slop-machine-sparkle");

    editor.commands.setContent("<p>done</p>");
    flushSync();
    expect(element.querySelector(".probe-sticker")).toBeNull();
  });
});
