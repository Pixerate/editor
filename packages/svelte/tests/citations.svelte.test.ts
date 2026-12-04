// Source manager and citation picker (#1036).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { mount, unmount, flushSync } from "svelte";
import { Editor } from "@tiptap/core";
import { createRichTextPreset, getCitations, getCitationSources, getFootnotes, type CslItem } from "@pixerate/editor";
import * as SvelteEditor from "../src";
import { CitationPicker, CitationSourcesPanel, createCitationSources } from "../src";

let target: HTMLDivElement;
let editor: Editor;
const mounted: ReturnType<typeof mount>[] = [];

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" };
const lee: CslItem = { id: "lee2019", type: "article-journal", title: "Zebras", author: [{ family: "Lee", given: "Mo" }], issued: { "date-parts": [[2019]] }, "container-title": "Nature" };

beforeAll(() => {
  document.elementFromPoint = () => null;
  HTMLElement.prototype.scrollIntoView = () => {};
  Range.prototype.getClientRects = () => [] as any;
  Range.prototype.getBoundingClientRect = () => ({}) as DOMRect;
});

beforeEach(() => {
  target = document.createElement("div");
  document.body.appendChild(target);
  editor = new Editor({ extensions: createRichTextPreset({ citations: true, footnotes: true }), content: "<p>Reading matters.</p>" });
});

afterEach(() => {
  mounted.splice(0).forEach((c) => unmount(c));
  target.remove();
  editor.destroy();
});

function show(component: any, props: Record<string, unknown>) {
  mounted.push(mount(component, { target, props }));
  flushSync();
}

const q = <T extends Element = HTMLElement>(selector: string) => target.querySelector<T>(selector)!;
const qa = (selector: string) => Array.from(target.querySelectorAll<HTMLElement>(selector));

function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  flushSync();
}

function click(selector: string) {
  q<HTMLElement>(selector).click();
  flushSync();
}

describe("Svelte CitationSourcesPanel", () => {
  it("is exported with CitationPicker and createCitationSources", () => {
    expect(SvelteEditor.CitationSourcesPanel).toBeDefined();
    expect(SvelteEditor.CitationPicker).toBeDefined();
    expect(SvelteEditor.createCitationSources).toBeDefined();
  });

  it("tracks sources reactively with createCitationSources", () => {
    const sources = createCitationSources(editor);
    expect(sources.current.sources).toEqual([]);
    editor.commands.addSource(smith);
    expect(sources.current.sources.map((s) => s.id)).toEqual(["smith2020"]);
    sources.destroy();
  });

  it("renders nothing without the citations extension", () => {
    const plain = new Editor({ extensions: createRichTextPreset({}), content: "<p>x</p>" });
    show(CitationSourcesPanel, { editor: plain });
    expect(q("[data-citation-sources-panel]")).toBeNull();
    plain.destroy();
  });

  it("adds, edits, imports and removes sources, refusing to remove cited ones", () => {
    const onChange = vi.fn();
    show(CitationSourcesPanel, { editor, onChange });
    expect(q(".pixerate-citation-sources-empty").textContent).toMatch(/No sources yet/);
    click('[data-action="add"]');
    type(q('select[name="type"]'), "book");
    expect(q('input[name="issue"]')).toBeNull();
    type(q('input[name="title"]'), "A Book");
    type(q('textarea[name="author"]'), "Smith, Jane");
    type(q('input[name="issued"]'), "2020");
    type(q('input[name="publisher"]'), "Penguin");
    q<HTMLFormElement>("form[data-citation-source-form]").requestSubmit();
    flushSync();
    expect(getCitationSources(editor.state.doc)).toEqual([{ id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" }]);
    expect(onChange).toHaveBeenLastCalledWith({ action: "add", ids: ["smith2020"] });
    expect(q('[data-source-id="smith2020"]').textContent).toContain("Smith, J. (2020). A Book. Penguin.");

    click('[data-source-id="smith2020"] [data-action="edit"]');
    type(q('input[name="issued"]'), "May 2020");
    q<HTMLFormElement>("form[data-citation-source-form]").requestSubmit();
    flushSync();
    expect(q("[data-citation-error]").textContent).toMatch(/Date must be/);
    type(q('input[name="issued"]'), "2021");
    q<HTMLFormElement>("form[data-citation-source-form]").requestSubmit();
    flushSync();
    expect(getCitationSources(editor.state.doc)[0].issued).toEqual({ "date-parts": [[2021]] });

    click('[data-action="import"]');
    type(q('textarea[name="import"]'), JSON.stringify([lee]));
    click('[data-action="run-import"]');
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020", "lee2019"]);
    expect(target.textContent).toContain("Added 1 source.");

    editor.commands.setTextSelection(8);
    editor.commands.insertCitation({ items: [{ id: "smith2020" }] });
    flushSync();
    expect(q('[data-source-id="smith2020"]').textContent).toContain("cited once");
    expect(q<HTMLButtonElement>('[data-source-id="smith2020"] [data-action="remove"]').disabled).toBe(true);
    click('[data-source-id="lee2019"] [data-action="remove"]');
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020"]);
    expect(onChange).toHaveBeenLastCalledWith({ action: "remove", ids: ["lee2019"] });
  });

  it("switches the style and hides writes when read-only", () => {
    editor.commands.addSource(smith);
    show(CitationSourcesPanel, { editor });
    type(q("select[data-citation-style]"), "mla");
    expect(editor.state.doc.attrs.citationStyle).toBe("mla");
    editor.setEditable(false);
    flushSync();
    expect(q('[data-action="add"]')).toBeNull();
    expect(q('[data-action="edit"]')).toBeNull();
    expect(q<HTMLSelectElement>("select[data-citation-style]").disabled).toBe(true);
  });
});

describe("Svelte CitationPicker", () => {
  it("searches, sets locator and prefix, previews and inserts in place of the slash text", () => {
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    editor.commands.setTextSelection(16);
    editor.commands.insertContent("/cite");
    const onInsert = vi.fn();
    show(CitationPicker, { editor, range: { from: 16, to: 21 }, onInsert });
    expect(qa("[data-source-id]").map((el) => el.dataset.sourceId)).toEqual(["smith2020", "lee2019"]);
    type(q('input[type="search"]'), "zebra");
    expect(qa("[data-source-id]").map((el) => el.dataset.sourceId)).toEqual(["lee2019"]);
    type(q('input[type="search"]'), "");
    expect(q<HTMLButtonElement>('[data-action="insert"]').disabled).toBe(true);
    click('[data-source-id="smith2020"] button');
    type(q('[data-cite-item="smith2020"] input[aria-label="Locator"]'), "4");
    type(q('[data-cite-item="smith2020"] input[aria-label="Prefix"]'), "see");
    expect(q("[data-citation-preview]").textContent).toBe("(see Smith, 2020, p. 4)");
    click('[data-action="insert"]');
    expect(getCitations(editor.state.doc).map((c) => [c.items, c.text])).toEqual([[[{ id: "smith2020", locator: "4", prefix: "see" }], "(see Smith, 2020, p. 4)"]]);
    expect(editor.getText()).not.toContain("/cite");
    expect(onInsert).toHaveBeenCalledWith({ items: [expect.objectContaining({ id: "smith2020", locator: "4", prefix: "see" })], suppressAuthor: false });
  });

  it("leaves the author out, puts note citations in footnotes and cancels with Escape", () => {
    editor.commands.addSource(smith);
    editor.commands.setTextSelection(8);
    const onCancel = vi.fn();
    show(CitationPicker, { editor, onCancel });
    click('[data-source-id="smith2020"] button');
    click('input[type="checkbox"]');
    expect(q("[data-citation-preview]").textContent).toBe("(2020)");
    editor.commands.setCitationStyle("chicago-note");
    flushSync();
    click('[data-action="insert"]');
    expect(getFootnotes(editor.state.doc)).toHaveLength(1);
    q("[data-citation-picker]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows an empty state without sources", () => {
    show(CitationPicker, { editor, emptyText: "Add sources first" });
    expect(target.textContent).toContain("Add sources first");
  });
});
