// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { InlineSticker } from "@pixerate/editor";
import { createReactInlineStickerNodeView, type InlineStickerNodeProps } from "../src";

const StickerProbe: React.FC<InlineStickerNodeProps> = ({ state }) => (
  <span className="probe-sticker" data-id={state.id} data-size={state.size}>
    {state.label ?? state.shortcode}
  </span>
);

let editor: Editor | null = null;
let element: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
  element?.remove();
  element = null;
});

describe("React inline sticker node view", () => {
  it("mounts inside <span data-type=sticker> and updates on attribute changes", async () => {
    element = document.createElement("div");
    document.body.appendChild(element);

    editor = new Editor({
      element,
      extensions: [
        StarterKit,
        InlineSticker.configure({
          size: 24,
          nodeView: createReactInlineStickerNodeView(StickerProbe),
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

    await new Promise((r) => setTimeout(r, 20));
    const probe = () => element!.querySelector(".probe-sticker") as HTMLElement;
    expect(probe()).not.toBeNull();
    expect(probe().dataset.id).toBe("slop-machine-slop-bucket");
    expect(probe().dataset.size).toBe("24");
    expect(probe().textContent).toBe("Slop Bucket");

    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, "id", "slop-machine-sparkle"));
    await new Promise((r) => setTimeout(r, 20));
    expect(probe().dataset.id).toBe("slop-machine-sparkle");

    editor.commands.setContent("<p>done</p>");
    await new Promise((r) => setTimeout(r, 20));
    expect(element.querySelector(".probe-sticker")).toBeNull();
  });
});
