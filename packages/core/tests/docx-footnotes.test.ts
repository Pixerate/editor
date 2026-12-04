// @vitest-environment jsdom
// Word footnotes and citation fields in the DOCX export, and footnotes back from the DOCX import (#1036).
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import {
  createDocxParts,
  createRichTextPreset,
  docxToDocumentImport,
  exportDocx,
  getCitations,
  getFootnotes,
  readZip,
  type CslItem,
  type DocxJSONNode,
} from "../src";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function make(content: string | DocxJSONNode = "<p>Reading matters. Writing too.</p>") {
  const editor = new Editor({ extensions: createRichTextPreset({ citations: true, footnotes: true }), content: content as any });
  editors.push(editor);
  return editor;
}

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane Q." }], issued: { "date-parts": [[2020, 5]] }, publisher: "Penguin", "publisher-place": "London" };
const lee: CslItem = { id: "lee.2019", type: "article-journal", title: "An article", author: [{ family: "Lee", given: "Mo" }], issued: { "date-parts": [[2019]] }, "container-title": "Journal", volume: "2", page: "1-9" };
const who: CslItem = { id: "who2021", type: "report", title: "Global report", author: [{ literal: "World Health Organization" }], issued: { "date-parts": [[2021]] }, publisher: "WHO" };

function after(editor: Editor, word: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(word)) found = pos + node.text!.indexOf(word) + word.length;
  });
  return found;
}

function partsOf(editor: Editor | DocxJSONNode, options = {}) {
  const { parts, report } = createDocxParts(editor as any, options);
  const get = (name: string) => {
    const part = parts.find((p) => p.name === name);
    if (!part) return undefined;
    return typeof part.data === "string" ? part.data : new TextDecoder().decode(part.data);
  };
  return { parts, report, get };
}

/** Every XML part parses. */
function expectWellFormed(parts: { name: string; data: Uint8Array | string }[]) {
  for (const part of parts) {
    if (!/\.(xml|rels)$/.test(part.name)) continue;
    const xml = typeof part.data === "string" ? part.data : new TextDecoder().decode(part.data);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.getElementsByTagName("parsererror").length, part.name).toBe(0);
  }
}

function withFootnotes() {
  const editor = make();
  editor.commands.setTextSelection(after(editor, "matters"));
  editor.commands.insertFootnote({ content: "First note." });
  editor.commands.setTextSelection(after(editor, "too"));
  editor.commands.insertFootnote({ content: "Second note.\n\nWith a second paragraph." });
  return editor;
}

describe("DOCX export: footnotes", () => {
  it("writes Word footnotes with separators, the relationship, content type and styles", () => {
    const { parts, report, get } = partsOf(withFootnotes());
    const document = get("word/document.xml")!;
    expect(document).toContain('<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>');
    expect(document).toContain('<w:footnoteReference w:id="2"/>');
    // The notes are not flattened into the body any more.
    expect(document).not.toContain("First note.");
    const footnotes = get("word/footnotes.xml")!;
    expect(footnotes).toContain('<w:footnote w:type="separator" w:id="-1">');
    expect(footnotes).toContain("<w:separator/>");
    expect(footnotes).toContain('<w:footnote w:type="continuationSeparator" w:id="0">');
    expect(footnotes).toContain("<w:continuationSeparator/>");
    expect(footnotes).toMatch(/<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"\/><\/w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"\/><\/w:rPr><w:footnoteRef\/><\/w:r><w:r><w:t xml:space="preserve"> <\/w:t><\/w:r><w:r><w:t xml:space="preserve">First note\.<\/w:t>/);
    // A two-paragraph note: both paragraphs in the note, only the first with the number.
    const second = footnotes.slice(footnotes.indexOf('<w:footnote w:id="2">'));
    expect(second.match(/<w:footnoteRef\/>/g)).toHaveLength(1);
    expect(second).toContain("With a second paragraph.");
    expect(get("[Content_Types].xml")).toContain('<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>');
    expect(get("word/_rels/document.xml.rels")).toMatch(/Type="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/relationships\/footnotes" Target="footnotes.xml"/);
    expect(get("word/settings.xml")).toContain('<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat>');
    const styles = get("word/styles.xml")!;
    expect(styles).toContain('w:styleId="FootnoteText"');
    expect(styles).toMatch(/w:styleId="FootnoteReference">.*?<w:vertAlign w:val="superscript"\/>/);
    expect(report.written.footnotes).toBe(2);
    expect(JSON.stringify(report.dropped)).not.toMatch(/footnote/);
    expectWellFormed(parts);
  });

  it("writes no footnotes part for a document without footnotes", () => {
    const { get, report } = partsOf(make());
    expect(get("word/footnotes.xml")).toBeUndefined();
    expect(get("word/settings.xml")).not.toContain("footnotePr");
    expect(report.written.footnotes).toBe(0);
  });

  it("puts Chicago note citations in the footnotes", () => {
    const editor = make();
    editor.commands.addSource(smith);
    editor.commands.setCitationStyle("chicago-note");
    editor.commands.setTextSelection(after(editor, "matters"));
    editor.commands.insertCitation({ items: [{ id: "smith2020", locator: "4" }] });
    expect(getCitations(editor.state.doc)[0].inNote).toBe(true);
    const { get } = partsOf(editor);
    expect(get("word/document.xml")).not.toContain("A Book");
    expect(get("word/footnotes.xml")).toMatch(/Jane Q\. Smith, <\/w:t><\/w:r><w:r><w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">A Book<\/w:t>/);
  });

  it("reports footnotes without a reference and references without a footnote", () => {
    const doc: DocxJSONNode = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "A" }, { type: "footnoteReference", attrs: { id: "gone", number: 1 } }] },
        { type: "footnotes", content: [{ type: "footnote", attrs: { id: "orphan" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Lost" }] }] }] },
      ],
    };
    const { get, report } = partsOf(doc);
    expect(get("word/footnotes.xml")).toBeUndefined();
    expect(get("word/document.xml")).toContain('<w:vertAlign w:val="superscript"/></w:rPr><w:t xml:space="preserve">1</w:t>');
    expect(report.dropped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "node", name: "footnote", reason: "footnote without a reference in the text" }),
        expect.objectContaining({ kind: "node", name: "footnoteReference", reason: "footnote is not in the document, written as its number" }),
      ]),
    );
  });

  it("round-trips footnotes through the DOCX import as footnote nodes", async () => {
    const { data } = await exportDocx(withFootnotes(), { compression: "store" });
    const zip = await readZip(data);
    expect(zip.entries.map((e) => e.name)).toContain("word/footnotes.xml");
    const imported = await docxToDocumentImport(data);
    expect(imported.html).toContain('<sup data-type="footnote-reference" data-id="docx-fn-1">1</sup>');
    const copy = make(imported.html);
    expect(getFootnotes(copy.state.doc).map((f) => [f.number, f.text])).toEqual([
      [1, "First note."],
      [2, "Second note.\n\nWith a second paragraph."],
    ]);
    // The old flattened form stays available.
    expect((await docxToDocumentImport(data, { notes: "list" })).html).toContain("<hr><ol><li><p data-style=\"FootnoteText\"> First note.</p></li>");
  });
});

describe("DOCX export: Word citation fields", () => {
  function cited() {
    const editor = make("<p>Reading matters. Writing too. Health counts.</p>");
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    editor.commands.addSource(who);
    editor.commands.setTextSelection(after(editor, "matters"));
    editor.commands.insertCitation({ items: [{ id: "smith2020", locator: "4", prefix: "see" }, { id: "lee.2019", label: "chapter", locator: "2" }] });
    editor.commands.setTextSelection(after(editor, "too"));
    editor.commands.insertCitation({ items: [{ id: "lee.2019" }], suppressAuthor: true });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertBibliography({ includeUncited: true });
    return editor;
  }

  it("writes rendered text, not fields, by default", () => {
    const { get } = partsOf(cited());
    expect(get("word/document.xml")).not.toContain("CITATION");
    expect(get("customXml/item1.xml")).toBeUndefined();
  });

  it("writes CITATION fields in citation controls, keeping the rendered text as the result", () => {
    const { parts, report, get } = partsOf(cited(), { citationFields: true });
    const document = get("word/document.xml")!;
    expect(document).toContain("<w:sdtPr><w:id w:val=\"1\"/><w:citation/></w:sdtPr><w:sdtContent>");
    expect(document).toContain('<w:instrText xml:space="preserve"> CITATION smith2020 \\p "4" \\f "see " \\l 1033  \\m lee2019 \\s " chap. 2" </w:instrText>');
    expect(document).toContain('<w:instrText xml:space="preserve"> CITATION lee2019 \\n \\l 1033  </w:instrText>');
    // The field result is the editor's rendering, between `separate` and `end`.
    expect(document).toMatch(/<w:fldChar w:fldCharType="separate"\/><\/w:r><w:r><w:t xml:space="preserve">\(Lee, 2019, Chapter 2; see Smith, 2020, p\. 4\)<\/w:t><\/w:r><w:r><w:fldChar w:fldCharType="end"\/>/);
    expect(report.written.citationFields).toBe(2);
    expectWellFormed(parts);
  });

  it("writes the bibliography as a BIBLIOGRAPHY field in a Bibliographies content control", () => {
    const { get } = partsOf(cited(), { citationFields: true });
    const document = get("word/document.xml")!;
    expect(document).toContain('<w:docPartObj><w:docPartGallery w:val="Bibliographies"/><w:docPartUnique/></w:docPartObj>');
    const bib = document.slice(document.indexOf("Bibliographies"));
    expect(bib).toContain('<w:instrText xml:space="preserve"> BIBLIOGRAPHY </w:instrText>');
    expect(bib.match(/<w:pStyle w:val="Bibliography"\/>/g)).toHaveLength(3);
    expect(bib.match(/w:fldCharType="begin"/g)).toHaveLength(1);
    expect(bib.match(/w:fldCharType="end"/g)).toHaveLength(1);
    expect(bib).toContain("Smith, J. Q. (2020). ");
  });

  it("writes the sources to Word's source list", () => {
    const { get } = partsOf(cited(), { citationFields: true });
    const item = get("customXml/item1.xml")!;
    expect(item).toContain('<b:Sources SelectedStyle="\\APASixthEditionOfficeOnline.xsl" StyleName="APA" Version="6" xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"');
    expect(item).toContain("<b:Tag>smith2020</b:Tag><b:SourceType>Book</b:SourceType>");
    expect(item).toContain("<b:Author><b:Author><b:NameList><b:Person><b:Last>Smith</b:Last><b:First>Jane</b:First><b:Middle>Q.</b:Middle></b:Person></b:NameList></b:Author></b:Author>");
    expect(item).toContain("<b:Year>2020</b:Year><b:Month>May</b:Month>");
    expect(item).toContain("<b:City>London</b:City>");
    expect(item).toContain("<b:Tag>lee2019</b:Tag><b:SourceType>JournalArticle</b:SourceType>");
    expect(item).toContain("<b:JournalName>Journal</b:JournalName>");
    expect(item).toContain("<b:Corporate>World Health Organization</b:Corporate>");
    expect(item).toContain("<b:Institution>WHO</b:Institution>");
    expect(get("customXml/itemProps1.xml")).toContain('<ds:schemaRef ds:uri="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"/>');
    expect(get("customXml/_rels/item1.xml.rels")).toContain('Target="itemProps1.xml"');
    expect(get("word/_rels/document.xml.rels")).toContain('Target="../customXml/item1.xml"');
    expect(get("[Content_Types].xml")).toContain('<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/>');
    // Same document, same file.
    expect(partsOf(cited(), { citationFields: true }).get("customXml/itemProps1.xml")).toBe(get("customXml/itemProps1.xml"));
  });

  it("names Word's matching style and keeps note citations as fields inside footnotes", () => {
    const editor = cited();
    editor.commands.setCitationStyle("chicago-note");
    const { get } = partsOf(editor, { citationFields: true });
    expect(get("customXml/item1.xml")).toContain('StyleName="Chicago"');
    expect(get("word/footnotes.xml")).toContain("<w:citation/>");
    expect(get("word/footnotes.xml")).toContain(" CITATION smith2020 ");
  });

  it("writes citations of unknown sources as text", () => {
    const editor = cited();
    editor.commands.removeSource("who2021");
    editor.commands.setTextSelection(after(editor, "counts"));
    editor.commands.insertCitation({ items: [{ id: "nobody" }] });
    const { get, report } = partsOf(editor, { citationFields: true });
    expect(report.written.citationFields).toBe(2);
    expect(get("customXml/item1.xml")).not.toContain("nobody");
  });

  it("imports the field results back as text", async () => {
    const { data } = await exportDocx(cited(), { citationFields: true, compression: "store" });
    const { text } = await docxToDocumentImport(data);
    expect(text).toContain("Reading matters(Lee, 2019, Chapter 2; see Smith, 2020, p. 4).");
    expect(text).toContain("References");
  });
});
