// @vitest-environment jsdom
// Source manager and citation picker (#1036).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Editor } from "@tiptap/core";
import { createRichTextPreset, getCitations, getCitationSources, getFootnotes, type CslItem } from "@pixerate/editor";
import * as ReactEditor from "../src";
import { CitationPicker, CitationSourcesPanel } from "../src";

let container: HTMLDivElement;
let root: Root;
let editor: Editor;

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" };
const lee: CslItem = { id: "lee2019", type: "article-journal", title: "Zebras", author: [{ family: "Lee", given: "Mo" }], issued: { "date-parts": [[2019]] }, "container-title": "Nature" };

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  document.elementFromPoint = () => null;
  HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getClientRects = () => [] as any;
  Range.prototype.getBoundingClientRect = () => ({}) as DOMRect;
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  editor = new Editor({ extensions: createRichTextPreset({ citations: true, footnotes: true }), content: "<p>Reading matters.</p>" });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  editor.destroy();
});

const q = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector)!;
const qa = (selector: string) => Array.from(container.querySelectorAll<HTMLElement>(selector));

/** Sets a controlled input's value the way React notices. */
function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

describe("CitationSourcesPanel", () => {
  it("is exported with CitationPicker and useCitationSources", () => {
    expect(ReactEditor.CitationSourcesPanel).toBeDefined();
    expect(ReactEditor.CitationPicker).toBeDefined();
    expect(ReactEditor.useCitationSources).toBeDefined();
  });

  it("renders nothing without the citations extension", async () => {
    const plain = new Editor({ extensions: createRichTextPreset({}), content: "<p>x</p>" });
    await act(async () => root.render(<CitationSourcesPanel editor={plain} />));
    expect(container.innerHTML).toBe("");
    plain.destroy();
  });

  it("adds, edits, imports and removes sources, refusing to remove cited ones", async () => {
    const onChange = vi.fn();
    await act(async () => root.render(<CitationSourcesPanel editor={editor} onChange={onChange} />));
    expect(q(".pixerate-citation-sources-empty").textContent).toMatch(/No sources yet/);

    await act(async () => q<HTMLButtonElement>('[data-action="add"]').click());
    await act(async () => {
      type(q('select[name="type"]'), "book");
    });
    // Book fields only: no journal issue field.
    expect(q('input[name="issue"]')).toBeNull();
    await act(async () => {
      type(q('input[name="title"]'), "A Book");
      type(q('textarea[name="author"]'), "Smith, Jane");
      type(q('input[name="issued"]'), "2020");
      type(q('input[name="publisher"]'), "Penguin");
    });
    await act(async () => q<HTMLButtonElement>('[data-action="save"]').click());
    expect(getCitationSources(editor.state.doc)).toEqual([{ id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" }]);
    expect(onChange).toHaveBeenLastCalledWith({ action: "add", ids: ["smith2020"] });
    expect(q('[data-source-id="smith2020"]').textContent).toContain("Smith, J. (2020). A Book. Penguin.");

    // A bad date is refused with a message.
    await act(async () => q<HTMLButtonElement>('[data-source-id="smith2020"] [data-action="edit"]').click());
    await act(async () => type(q('input[name="issued"]'), "May 2020"));
    await act(async () => q<HTMLButtonElement>('[data-action="save"]').click());
    expect(q("[data-citation-error]").textContent).toMatch(/Date must be/);
    await act(async () => {
      type(q('input[name="issued"]'), "2021");
    });
    await act(async () => q<HTMLButtonElement>('[data-action="save"]').click());
    expect(getCitationSources(editor.state.doc)[0].issued).toEqual({ "date-parts": [[2021]] });

    await act(async () => q<HTMLButtonElement>('[data-action="import"]').click());
    await act(async () => type(q('textarea[name="import"]'), JSON.stringify([lee])));
    await act(async () => q<HTMLButtonElement>('[data-action="run-import"]').click());
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020", "lee2019"]);
    expect(container.textContent).toContain("Added 1 source.");

    await act(async () => {
      editor.commands.setTextSelection(8);
      editor.commands.insertCitation({ items: [{ id: "smith2020" }] });
    });
    expect(q('[data-source-id="smith2020"]').textContent).toContain("cited once");
    expect(q<HTMLButtonElement>('[data-source-id="smith2020"] [data-action="remove"]').disabled).toBe(true);
    await act(async () => q<HTMLButtonElement>('[data-source-id="lee2019"] [data-action="remove"]').click());
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020"]);
    expect(onChange).toHaveBeenLastCalledWith({ action: "remove", ids: ["lee2019"] });
  });

  it("switches the style and hides writes when read-only", async () => {
    editor.commands.addSource(smith);
    await act(async () => root.render(<CitationSourcesPanel editor={editor} />));
    await act(async () => type(q("select[data-citation-style]"), "mla"));
    expect(editor.state.doc.attrs.citationStyle).toBe("mla");
    await act(async () => editor.setEditable(false));
    expect(q('[data-action="add"]')).toBeNull();
    expect(q('[data-action="edit"]')).toBeNull();
    expect(q<HTMLSelectElement>("select[data-citation-style]").disabled).toBe(true);
  });
});

describe("CitationPicker", () => {
  it("searches, sets locator, prefix and suppress author, previews and inserts in place of the slash text", async () => {
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    editor.commands.setTextSelection(16);
    editor.commands.insertContent("/cite");
    const onInsert = vi.fn();
    await act(async () => root.render(<CitationPicker editor={editor} range={{ from: 16, to: 21 }} onInsert={onInsert} />));
    expect(qa("[data-source-id]").map((el) => el.dataset.sourceId)).toEqual(["smith2020", "lee2019"]);
    await act(async () => type(q('input[type="search"]'), "zebra"));
    expect(qa("[data-source-id]").map((el) => el.dataset.sourceId)).toEqual(["lee2019"]);
    await act(async () => type(q('input[type="search"]'), ""));
    expect(q<HTMLButtonElement>('[data-action="insert"]').disabled).toBe(true);
    await act(async () => q<HTMLButtonElement>('[data-source-id="smith2020"] button').click());
    await act(async () => {
      type(q('[data-cite-item="smith2020"] input[aria-label="Locator"]'), "4");
      type(q('[data-cite-item="smith2020"] input[aria-label="Prefix"]'), "see");
    });
    expect(q("[data-citation-preview]").textContent).toBe("(see Smith, 2020, p. 4)");
    await act(async () => q<HTMLButtonElement>('[data-action="insert"]').click());
    expect(getCitations(editor.state.doc).map((c) => [c.items, c.text])).toEqual([[[{ id: "smith2020", locator: "4", prefix: "see" }], "(see Smith, 2020, p. 4)"]]);
    expect(editor.getText()).not.toContain("/cite");
    expect(onInsert).toHaveBeenCalledWith({ items: [{ id: "smith2020", locator: "4", prefix: "see" }], suppressAuthor: false });
  });

  it("leaves the author out, puts note citations in footnotes and cancels with Escape", async () => {
    editor.commands.addSource(smith);
    editor.commands.setTextSelection(8);
    const onCancel = vi.fn();
    await act(async () => root.render(<CitationPicker editor={editor} onCancel={onCancel} />));
    await act(async () => q<HTMLButtonElement>('[data-source-id="smith2020"] button').click());
    await act(async () => q<HTMLInputElement>('input[type="checkbox"]').click());
    expect(q("[data-citation-preview]").textContent).toBe("(2020)");
    await act(async () => {
      editor.commands.setCitationStyle("chicago-note");
    });
    await act(async () => q<HTMLButtonElement>('[data-action="insert"]').click());
    expect(getFootnotes(editor.state.doc)).toHaveLength(1);
    await act(async () => q('[data-citation-picker]').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows an empty state without sources", async () => {
    await act(async () => root.render(<CitationPicker editor={editor} emptyState="Add sources first" />));
    expect(container.textContent).toContain("Add sources first");
  });
});
