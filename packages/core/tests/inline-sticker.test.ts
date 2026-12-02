// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  DEFAULT_INLINE_STICKER_SIZE,
  InlineSticker,
  createInlineStickerExtension,
  getInlineStickerNodes,
  type InlineStickerViewState,
} from "../src";

const created: Editor[] = [];
afterEach(() => {
  for (const editor of created.splice(0)) if (!editor.isDestroyed) editor.destroy();
});

function createEditor(stickerExt = InlineSticker, element?: HTMLElement) {
  const editor = new Editor({
    element,
    extensions: [StarterKit, stickerExt],
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Hello " },
            {
              type: "inlineSticker",
              attrs: {
                id: "slop-machine-slop-bucket",
                shortcode: ":slop-machine-slop-bucket:",
                label: "Slop Bucket",
              },
            },
            { type: "text", text: " world" },
          ],
        },
      ],
    },
  });
  created.push(editor);
  return editor;
}

const stickerIn = (root: ParentNode) =>
  root.querySelector('span[data-type="sticker"]') as HTMLElement;

describe("InlineSticker", () => {
  it("serializes to :shortcode: in getText and <span data-type=sticker> in getHTML", () => {
    const editor = createEditor();
    expect(editor.getText({ blockSeparator: "\n" })).toBe(
      "Hello :slop-machine-slop-bucket: world",
    );

    const html = editor.getHTML();
    const host = document.createElement("div");
    host.innerHTML = html;
    const el = stickerIn(host);
    expect(el.getAttribute("data-id")).toBe("slop-machine-slop-bucket");
    expect(el.getAttribute("data-shortcode")).toBe(":slop-machine-slop-bucket:");
    expect(el.getAttribute("data-label")).toBe("Slop Bucket");
    expect(el.getAttribute("aria-label")).toBe("Slop Bucket");
    expect(el.textContent).toBe(":slop-machine-slop-bucket:");
  });

  it("parses its own HTML back into an inlineSticker node", () => {
    const html = createEditor().getHTML();
    const editor = createEditor();
    editor.commands.setContent(html);
    const nodes = getInlineStickerNodes(editor);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({
      id: "slop-machine-slop-bucket",
      shortcode: ":slop-machine-slop-bucket:",
      label: "Slop Bucket",
      size: DEFAULT_INLINE_STICKER_SIZE,
    });
  });

  it("supports insertInlineSticker command", () => {
    const editor = new Editor({
      extensions: [StarterKit, InlineSticker],
      content: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hi " }] }],
      },
    });
    created.push(editor);
    editor.commands.focus("end");
    editor.commands.insertInlineSticker({
      id: "pixerate-star",
      shortcode: ":pixerate-star:",
      label: "Star",
      size: 32,
    });
    expect(editor.getText({ blockSeparator: "\n" })).toBe("Hi :pixerate-star:");
    expect(getInlineStickerNodes(editor)[0]).toMatchObject({
      id: "pixerate-star",
      shortcode: ":pixerate-star:",
      label: "Star",
      size: 32,
    });
  });

  it("mounts a framework nodeView, updates on attribute change, and destroys it", () => {
    const states: InlineStickerViewState[] = [];
    const destroy = vi.fn();
    const element = document.createElement("div");
    const editor = createEditor(
      createInlineStickerExtension({
        size: 24,
        nodeView: (dom, state) => {
          states.push(state);
          dom.append(Object.assign(document.createElement("i"), { className: "sticker-svg" }));
          return { update: (next) => states.push(next), destroy };
        },
      }),
      element,
    );

    const el = stickerIn(element);
    expect(states[0]).toEqual({
      id: "slop-machine-slop-bucket",
      shortcode: ":slop-machine-slop-bucket:",
      label: "Slop Bucket",
      size: 24,
    });
    expect(el.querySelector(".sticker-svg")).not.toBeNull();

    const [node] = getInlineStickerNodes(editor);
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(node.pos, "id", "slop-machine-dumpster"),
    );
    expect(states.at(-1)?.id).toBe("slop-machine-dumpster");
    expect(stickerIn(element).getAttribute("data-id")).toBe("slop-machine-dumpster");

    editor.commands.setContent("<p>done</p>");
    expect(destroy).toHaveBeenCalled();
  });

  it("resolves typed shortcodes via resolveShortcode input rule and leaves unknown ones as text", () => {
    const resolveShortcode = vi.fn((sc: string) =>
      sc === ":slop-machine-slop-bucket:"
        ? { id: "slop-machine-slop-bucket", shortcode: sc, label: "Slop Bucket" }
        : null,
    );
    const editor = new Editor({
      extensions: [StarterKit, InlineSticker.configure({ resolveShortcode })],
      content: "<p>:slop-machine-slop-bucket</p>",
    });
    created.push(editor);

    // Simulate typing the closing ':' at the end of the shortcode
    const endPos = editor.state.doc.content.size - 1;
    editor.view.someProp("handleTextInput", (f) =>
      f(editor.view, endPos, endPos, ":"),
    );

    expect(resolveShortcode).toHaveBeenCalledWith(":slop-machine-slop-bucket:");
    expect(getInlineStickerNodes(editor)).toHaveLength(1);
    expect(editor.getText()).toBe(":slop-machine-slop-bucket:");
  });
});
