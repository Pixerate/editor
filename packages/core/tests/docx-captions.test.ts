// @vitest-environment jsdom
// Captions and cross-references to them through DOCX (#570): Word's SEQ and REF fields.
import { describe, it, expect, beforeAll } from "vitest";
import { Editor } from "@tiptap/core";
import { createRichTextPreset, docxToDocumentImport, exportDocx, getCaptions, readZip } from "../src";
import {
  captionBookmarkName,
  captionIdFromBookmark,
  parseRefInstruction,
  parseSeqInstruction,
  seqIdentifier,
} from "../src/extensions/document-structure/caption-fields";
import { buildZip } from "./helpers/zip-writer";

beforeAll(() => {
  (globalThis as any).DOMParser ??= window.DOMParser;
});

function make(content: string, options: Record<string, unknown> = {}) {
  return new Editor({ extensions: createRichTextPreset({ captions: true, crossReferences: true, ...options } as any), content });
}

const refs = (editor: Editor) => {
  const out: Array<{ targetType: string; targetId: string; label: string; broken: boolean }> = [];
  editor.state.doc.descendants((n) => {
    if (n.type.name === "crossReference") out.push({ targetType: n.attrs.targetType, targetId: n.attrs.targetId, label: n.attrs.label, broken: n.attrs.broken });
  });
  return out;
};

async function documentXml(data: Uint8Array) {
  const zip = await readZip(data);
  return zip.readText("word/document.xml");
}

describe("caption field helpers", () => {
  it("round-trip bookmark names and parse SEQ and REF instructions", () => {
    expect(captionBookmarkName("cap-ab12cd01")).toBe("_Ref_cap_ab12cd01");
    expect(captionIdFromBookmark("_Ref_cap_ab12cd01")).toBe("cap-ab12cd01");
    expect(captionIdFromBookmark("_Ref123456789")).toBe("cap-ref123456789");
    expect(seqIdentifier("Box story")).toBe("Box_story");
    expect(parseSeqInstruction(" SEQ Figure \\* ARABIC ")).toBe("Figure");
    expect(parseSeqInstruction(' SEQ "Box_story" \\s 1')).toBe("Box story");
    expect(parseSeqInstruction(" REF _Ref1 \\h ")).toBeNull();
    expect(parseRefInstruction(" REF _Ref1 \\h ")).toBe("_Ref1");
    expect(parseRefInstruction(" PAGEREF _Ref1 ")).toBeNull();
  });
});

describe("DOCX export and import of captions", () => {
  const CONTENT =
    '<p data-type="caption" data-label="Figure" id="cap-aaaa">A cat</p>' +
    '<p data-type="caption" data-label="Table" id="cap-bbbb">Prices</p>' +
    '<p data-type="caption" data-label="Figure" id="cap-cccc">A dog</p>' +
    "<p>See </p>";

  it("writes SEQ fields inside _Ref bookmarks and REF fields for references", async () => {
    const editor = make(CONTENT);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertCrossReference({ targetType: "caption", targetId: "cap-cccc" });
    editor.commands.insertContent(" and ");
    editor.commands.insertCrossReference({ targetType: "caption", targetId: "cap-aaaa", format: "text" });
    const { data } = await exportDocx(editor);
    const xml = await documentXml(data);
    expect(xml).toContain('<w:pStyle w:val="Caption"/>');
    expect(xml).toContain('<w:bookmarkStart w:id="3" w:name="_Ref_cap_cccc"/>');
    expect(xml).toContain('<w:fldSimple w:instr=" SEQ Figure \\* ARABIC "><w:r><w:t>2</w:t></w:r></w:fldSimple>');
    expect(xml).toContain('<w:fldSimple w:instr=" SEQ Table \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple>');
    expect(xml).toContain('<w:fldSimple w:instr=" REF _Ref_cap_cccc \\h "><w:r><w:t xml:space="preserve">Figure 2</w:t></w:r></w:fldSimple>');
    // A reference showing the caption's text has no Word field: it is written as text.
    expect(xml).toContain(">A cat</w:t>");
    editor.destroy();
  });

  it("reads them back as numbered captions with live references", async () => {
    const editor = make(CONTENT);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertCrossReference({ targetType: "caption", targetId: "cap-cccc" });
    const { data } = await exportDocx(editor);
    const imported = await docxToDocumentImport(data);
    const next = make(imported.html);
    expect(getCaptions(next.state.doc).map((c) => [c.id, c.label, c.number, c.text])).toEqual([
      ["cap-aaaa", "Figure", "1", "A cat"],
      ["cap-bbbb", "Table", "1", "Prices"],
      ["cap-cccc", "Figure", "2", "A dog"],
    ]);
    expect(refs(next)).toEqual([{ targetType: "caption", targetId: "cap-cccc", label: "Figure 2", broken: false }]);
    editor.destroy();
    next.destroy();
  });

  it("writes chapter numbers with STYLEREF", async () => {
    const editor = make('<h1>One</h1><p data-type="caption" data-label="Figure" id="cap-aaaa">A</p>', { captions: { chapterLevel: 1 } });
    const xml = await documentXml((await exportDocx(editor)).data);
    expect(xml).toContain('<w:fldSimple w:instr=" STYLEREF 1 \\s "><w:r><w:t>1</w:t></w:r></w:fldSimple>');
    expect(xml).toContain('<w:fldSimple w:instr=" SEQ Figure \\* ARABIC \\s 1 "><w:r><w:t>1</w:t></w:r></w:fldSimple>');
    editor.destroy();
  });

  it("reads Word's own captions (complex SEQ fields) and REF fields to them", async () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const r = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
    const fld = (instr: string, result: string) =>
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const body =
      `<w:p><w:pPr><w:pStyle w:val="Caption"/></w:pPr><w:bookmarkStart w:id="0" w:name="_Ref98765"/>${r("Figure ")}${fld(" SEQ Figure \\* ARABIC ", "1")}<w:bookmarkEnd w:id="0"/>${r(". Sunset over the bay")}</w:p>` +
      `<w:p>${r("As ")}${fld(" REF _Ref98765 \\h ", "Figure 1")}${r(" shows, and ")}${fld(" REF _Other \\h ", "Elsewhere")}${r(".")}</w:p>`;
    const docx = await buildZip([
      { name: "[Content_Types].xml", data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' },
      { name: "word/document.xml", data: `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>` },
    ]);
    const imported = await docxToDocumentImport(docx);
    const next = make(imported.html);
    expect(getCaptions(next.state.doc).map((c) => [c.id, c.label, c.number, c.text])).toEqual([["cap-ref98765", "Figure", "1", "Sunset over the bay"]]);
    expect(refs(next)).toEqual([{ targetType: "caption", targetId: "cap-ref98765", label: "Figure 1", broken: false }]);
    expect(next.getText()).toContain("shows, and Elsewhere.");
    // Without the captions extension the caption keeps its label and number as text.
    const plain = new Editor({ extensions: createRichTextPreset({}), content: imported.html });
    expect(plain.getText()).toContain("Figure 1 Sunset over the bay");
    next.destroy();
    plain.destroy();
  });
});
