// @vitest-environment jsdom
// Numbered captions, the list of figures and cross-references to captions (#570).
import { describe, it, expect, afterEach } from "vitest";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import {
  createRichTextPreset,
  getCaptions,
  getCrossReferenceTargets,
  getEditorMarkdown,
  listOfCaptionsTitle,
  type RichTextPresetOptions,
} from "../src";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function make(content: string, options: RichTextPresetOptions = {}) {
  const editor = new Editor({
    extensions: createRichTextPreset({ captions: true, crossReferences: true, ...options }),
    content,
  });
  editors.push(editor);
  return editor;
}

const caption = (label: string, text: string, id?: string) => `<p data-type="caption" data-label="${label}"${id ? ` id="${id}"` : ""}>${text}</p>`;
const numbers = (editor: Editor) => {
  const out: string[] = [];
  editor.state.doc.descendants((n) => {
    if (n.type.name === "caption") out.push(`${n.attrs.label} ${n.attrs.number}`);
  });
  return out;
};
const captionPos = (editor: Editor, id: string) => getCaptions(editor.state.doc).find((c) => c.id === id)!.pos;

describe("captions", () => {
  it("numbers each label separately, in document order, with stable ids", () => {
    const editor = make(`<p>Intro</p>${caption("Figure", "A cat")}${caption("Table", "Prices")}${caption("Figure", "A dog")}`);
    const captions = getCaptions(editor.state.doc);
    expect(captions.map((c) => [c.label, c.number, c.text])).toEqual([
      ["Figure", "1", "A cat"],
      ["Table", "1", "Prices"],
      ["Figure", "2", "A dog"],
    ]);
    expect(captions.every((c) => /^cap-/.test(c.id))).toBe(true);
    expect(new Set(captions.map((c) => c.id)).size).toBe(3);
    const html = editor.getHTML();
    expect(html).toContain('data-number="2"');
    expect(html).toContain("Figure 2: </span>");
    expect(editor.getText()).toContain("Figure 1: A cat");
  });

  it("renumbers when captions are added, moved or deleted, and undo restores the numbers", () => {
    const editor = make(`${caption("Figure", "First", "cap-a")}<p>x</p>${caption("Figure", "Second", "cap-b")}`);
    expect(numbers(editor)).toEqual(["Figure 1", "Figure 2"]);
    // Move the second caption to the top.
    const b = editor.state.doc.nodeAt(captionPos(editor, "cap-b"))!;
    const pos = captionPos(editor, "cap-b");
    editor.view.dispatch(editor.state.tr.delete(pos, pos + b.nodeSize).insert(0, b));
    expect(getCaptions(editor.state.doc).map((c) => [c.id, c.number])).toEqual([
      ["cap-b", "1"],
      ["cap-a", "2"],
    ]);
    const a = captionPos(editor, "cap-a");
    editor.view.dispatch(closeHistory(editor.state.tr.delete(a, a + editor.state.doc.nodeAt(a)!.nodeSize)));
    expect(getCaptions(editor.state.doc).map((c) => [c.id, c.number])).toEqual([["cap-b", "1"]]);
    editor.commands.undo();
    expect(getCaptions(editor.state.doc).map((c) => [c.id, c.number])).toEqual([
      ["cap-b", "1"],
      ["cap-a", "2"],
    ]);
  });

  it("numbers by chapter when asked", () => {
    const editor = make(
      `<h1>One</h1>${caption("Figure", "a")}${caption("Figure", "b")}<h2>Sub</h2>${caption("Figure", "c")}<h1>Two</h1>${caption("Figure", "d")}`,
      { captions: { chapterLevel: 1 } },
    );
    expect(numbers(editor)).toEqual(["Figure 1-1", "Figure 1-2", "Figure 1-3", "Figure 2-1"]);
  });

  it("gives a pasted copy a new id", () => {
    const editor = make(`${caption("Figure", "Same", "cap-x")}${caption("Figure", "Same", "cap-x")}`);
    const ids = getCaptions(editor.state.doc).map((c) => c.id);
    expect(ids[0]).toBe("cap-x");
    expect(ids[1]).not.toBe("cap-x");
  });

  it("does not count a caption deleted under tracked changes", () => {
    const editor = make(`${caption("Figure", "Gone", "cap-a")}${caption("Figure", "Kept", "cap-b")}`, { trackChanges: true });
    const a = captionPos(editor, "cap-a");
    const node = editor.state.doc.nodeAt(a)!;
    const mark = editor.schema.marks.deletion.create({ changeId: "c1", authorId: "u", authorName: "U", createdAt: 1 });
    editor.view.dispatch(editor.state.tr.addMark(a + 1, a + 1 + node.content.size, mark));
    const captions = getCaptions(editor.state.doc);
    expect(captions.map((c) => [c.id, c.deleted, c.number])).toEqual([
      ["cap-a", true, "1"],
      ["cap-b", false, "1"],
    ]);
  });

  it("inserts a caption below a figure or chart and above a table", () => {
    const editor = make(`<p>Body</p><table><tbody><tr><td><p>1</p></td></tr></tbody></table>`);
    expect(editor.commands.insertCaption({ text: "Below the paragraph", pos: 2 })).toBe(true);
    const tablePos = (() => {
      let found = -1;
      editor.state.doc.forEach((n, offset) => {
        if (n.type.name === "table") found = offset;
      });
      return found;
    })();
    expect(editor.commands.insertCaption({ label: "Table", text: "Prices", pos: tablePos })).toBe(true);
    expect(editor.state.doc.toJSON().content.map((n: any) => n.type)).toEqual(["paragraph", "caption", "caption", "table"]);
    expect(numbers(editor)).toEqual(["Figure 1", "Table 1"]);
  });

  it("writes markdown as an emphasised paragraph", () => {
    const editor = make(caption("Figure", "A cat"), { markdown: true });
    expect(getEditorMarkdown(editor).trim()).toBe("*Figure 1:* A cat");
  });
});

describe("list of figures", () => {
  it("lists one label's captions, linked, and follows changes", () => {
    const editor = make(`<nav data-type="list-of-captions" data-label="Figure"></nav>${caption("Figure", "A cat", "cap-a")}${caption("Table", "Prices")}`);
    const list = () => editor.state.doc.firstChild!;
    expect(list().attrs.entries).toEqual([{ id: "cap-a", number: "1", text: "A cat" }]);
    expect(editor.getHTML()).toContain('<a href="#cap-a" data-caption-id="cap-a">Figure 1: A cat</a>');
    expect(editor.getHTML()).toContain("List of Figures");
    editor.commands.setTextSelection(captionPos(editor, "cap-a") + 1);
    editor.commands.insertContent("Big ");
    expect(list().attrs.entries[0].text).toBe("Big A cat");
  });

  it("names lists by their label", () => {
    expect(listOfCaptionsTitle("Figure")).toBe("List of Figures");
    expect(listOfCaptionsTitle("Equation")).toBe("List of Equations");
    expect(listOfCaptionsTitle("Box")).toBe("List of Boxes");
    expect(listOfCaptionsTitle("Story")).toBe("List of Stories");
  });
});

describe("cross-references to captions", () => {
  it("lists captions as targets and shows label and number, number only or the caption text", () => {
    const editor = make(`${caption("Figure", "A cat", "cap-a")}${caption("Figure", "A dog", "cap-b")}<p>See </p>`);
    const targets = getCrossReferenceTargets(editor.state.doc).filter((t) => t.type === "caption");
    expect(targets.map((t) => [t.id, t.text])).toEqual([
      ["cap-a", "Figure 1"],
      ["cap-b", "Figure 2"],
    ]);
    const end = editor.state.doc.content.size - 1;
    for (const format of [undefined, "number", "text"] as const) {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.doc.content.size - 1)));
      expect(editor.commands.insertCrossReference({ targetType: "caption", targetId: "cap-b", ...(format ? { format } : {}) })).toBe(true);
    }
    const labels = () => {
      const out: string[] = [];
      editor.state.doc.descendants((n) => {
        if (n.type.name === "crossReference") out.push(n.attrs.label);
      });
      return out;
    };
    expect(end).toBeGreaterThan(0);
    expect(labels()).toEqual(["Figure 2", "2", "A dog"]);
    expect(editor.getHTML()).toContain('href="#cap-b"');
    // Removing the first caption renumbers the references; removing the target breaks them.
    const a = captionPos(editor, "cap-a");
    editor.view.dispatch(editor.state.tr.delete(a, a + editor.state.doc.nodeAt(a)!.nodeSize));
    expect(labels()).toEqual(["Figure 1", "1", "A dog"]);
    const b = captionPos(editor, "cap-b");
    editor.view.dispatch(editor.state.tr.delete(b, b + editor.state.doc.nodeAt(b)!.nodeSize));
    expect(editor.getText()).toContain("Error! Reference source not found.");
  });
});
