// @vitest-environment jsdom
// The shared logic behind the source manager and citation picker components (#1036).
import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import {
  citationSourceFromForm,
  citationSourceToForm,
  createCitationSourcesStore,
  createRichTextPreset,
  getCitations,
  getCitationSources,
  getCitationSourcesSnapshot,
  importCitationSources,
  insertPickedCitation,
  previewCitation,
  removeCitationSource,
  saveCitationSource,
  searchCitationSources,
  type CslItem,
} from "../src";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function make(options: Record<string, unknown> = { citations: true, footnotes: true }) {
  const editor = new Editor({ extensions: createRichTextPreset(options), content: "<p>Reading matters.</p>" });
  editors.push(editor);
  return editor;
}

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin", note: "kept" };
const lee: CslItem = { id: "lee2019", type: "article-journal", title: "Zebras", author: [{ family: "Lee", given: "Mo" }], issued: { "date-parts": [[2019]] }, "container-title": "Nature" };

describe("citation UI helpers", () => {
  it("snapshots sources with entries and counts, and notifies only on change", () => {
    const editor = make();
    expect(getCitationSourcesSnapshot(make({})).available).toBe(false);
    const store = createCitationSourcesStore(editor);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    editor.commands.addSource(smith);
    expect(listener).toHaveBeenCalledTimes(1);
    const snap = store.getSnapshot();
    expect(snap).toMatchObject({ available: true, editable: true, style: "apa" });
    expect(snap.sources[0]).toMatchObject({ id: "smith2020", description: "Smith · 2020 · A Book", entry: "Smith, J. (2020). A Book. Penguin.", citedBy: 0 });
    editor.commands.insertContent("x");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(snap);
    editor.commands.insertCitation({ items: [{ id: "smith2020" }] });
    expect(store.getSnapshot().sources[0].citedBy).toBe(1);
    off();
    store.destroy();
  });

  it("searches by key, author, title and journal", () => {
    const editor = make();
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    const { sources } = getCitationSourcesSnapshot(editor);
    expect(searchCitationSources(sources, "").map((s) => s.id)).toEqual(["smith2020", "lee2019"]);
    expect(searchCitationSources(sources, "lee").map((s) => s.id)).toEqual(["lee2019"]);
    expect(searchCitationSources(sources, "nature 2019").map((s) => s.id)).toEqual(["lee2019"]);
    expect(searchCitationSources(sources, "book jane").map((s) => s.id)).toEqual(["smith2020"]);
    expect(searchCitationSources(sources, "nothing")).toEqual([]);
  });

  it("converts forms to sources and back, keeping other fields, and validates", () => {
    const form = citationSourceToForm(smith);
    expect(form).toMatchObject({ id: "smith2020", type: "book", title: "A Book", author: "Smith, Jane", issued: "2020", publisher: "Penguin" });
    const back = citationSourceFromForm({ ...form, author: "Smith, Jane; World Health Organization\nLee", issued: "2020-05" }, { original: smith, taken: ["smith2020"] });
    expect(back.source).toEqual({ ...smith, author: [{ family: "Smith", given: "Jane" }, { literal: "World Health Organization" }, { family: "Lee" }], issued: { "date-parts": [[2020, 5]] } });
    expect(citationSourceFromForm({ ...citationSourceToForm(), title: "New", author: "Park, Su", issued: "2021" }, { taken: ["park2021"] }).source?.id).toBe("park2021a");
    expect(citationSourceFromForm(citationSourceToForm()).error).toMatch(/title or an author/);
    expect(citationSourceFromForm({ ...form, issued: "May 2020" }).error).toMatch(/Date must be/);
    expect(citationSourceFromForm({ ...form, id: "bad key" }).error).toMatch(/letters, digits/);
    expect(citationSourceFromForm({ ...form, id: "lee2019" }, { original: smith, taken: ["smith2020", "lee2019"] }).error).toMatch(/already used/);
  });

  it("saves, edits and removes sources as single undo steps, guarding cited ones", () => {
    const editor = make();
    const added = saveCitationSource(editor, { ...citationSourceToForm(), type: "book", title: "Fresh", author: "Ng, Al", issued: "2022" });
    expect(added).toEqual({ ok: true, id: "ng2022" });
    expect(saveCitationSource(editor, { ...citationSourceToForm(getCitationSources(editor.state.doc)[0]), title: "Fresher" }, "ng2022")).toEqual({ ok: true, id: "ng2022" });
    expect(getCitationSources(editor.state.doc)[0].title).toBe("Fresher");
    editor.commands.undo();
    expect(getCitationSources(editor.state.doc)[0].title).toBe("Fresh");
    editor.commands.insertCitation({ items: [{ id: "ng2022" }] });
    expect(saveCitationSource(editor, { ...citationSourceToForm(getCitationSources(editor.state.doc)[0]), id: "other" }, "ng2022")).toMatchObject({ ok: false, error: expect.stringMatching(/is cited/) });
    expect(removeCitationSource(editor, "ng2022")).toMatchObject({ ok: false, error: expect.stringMatching(/cited once/) });
    expect(saveCitationSource(editor, citationSourceToForm(), "ghost")).toMatchObject({ ok: false });
    editor.setEditable(false);
    expect(removeCitationSource(editor, "ng2022")).toEqual({ ok: false, error: "The document is read-only." });
  });

  it("imports reference-manager exports", () => {
    const editor = make();
    const bib = "@book{knuth1984, title={The TeXbook}, author={Knuth, Donald}, year={1984}, publisher={Addison-Wesley}}";
    expect(importCitationSources(editor, bib)).toEqual({ ok: true, added: ["knuth1984"], skipped: [], warnings: [] });
    expect(importCitationSources(editor, bib)).toMatchObject({ ok: true, added: [], skipped: ["knuth1984"] });
    expect(importCitationSources(editor, "hello")).toEqual({ ok: false, error: "Paste CSL-JSON, BibTeX or RIS." });
  });

  it("previews and inserts picked citations through the slash item", () => {
    const editor = make();
    editor.commands.addSource(smith);
    expect(previewCitation(editor, [{ id: "smith2020", locator: "4" }])).toBe("(Smith, 2020, p. 4)");
    expect(previewCitation(editor, [{ id: "smith2020" }], true)).toBe("(2020)");
    editor.commands.setTextSelection(1);
    editor.commands.insertContent("/cite");
    expect(insertPickedCitation(editor, [{ id: "smith2020", locator: " 4 ", label: "page", prefix: "", suffix: "" }], { range: { from: 1, to: 6 } })).toBe(true);
    expect(getCitations(editor.state.doc).map((c) => [c.items, c.text])).toEqual([[[{ id: "smith2020", locator: "4" }], "(Smith, 2020, p. 4)"]]);
    expect(editor.getText()).not.toContain("/cite");
    expect(insertPickedCitation(editor, [])).toBe(false);
  });
});
