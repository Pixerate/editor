// Citation formatting (#575): APA, MLA, Chicago author-date and notes, IEEE; and source import.
import { describe, expect, it } from "vitest";
import {
  detectSourceFormat,
  pandocCitation,
  parseSources,
  renderCitations,
  suggestSourceId,
  type CslItem,
} from "../src";

const article: CslItem = {
  id: "smith2020",
  type: "article-journal",
  title: "Learning to read: A study",
  author: [{ family: "Smith", given: "John Ronald" }, { family: "Jones", given: "Ann" }],
  issued: { "date-parts": [[2020]] },
  "container-title": "Journal of Reading",
  volume: "12",
  issue: "3",
  page: "45-67",
  DOI: "10.1000/xyz",
};
const book: CslItem = {
  id: "lee2019",
  type: "book",
  title: "The Book of Things",
  author: [{ family: "Lee", given: "Mary" }],
  issued: { "date-parts": [[2019]] },
  publisher: "Penguin",
  "publisher-place": "New York",
  edition: "2",
};
const chapter: CslItem = {
  id: "kim2018",
  type: "chapter",
  title: "A chapter",
  author: [{ family: "Kim", given: "Su" }, { family: "Park", given: "Ji" }, { family: "Cho", given: "Min" }],
  editor: [{ family: "Editor", given: "Eve" }],
  "container-title": "Big Book",
  page: "10-20",
  publisher: "MIT Press",
  "publisher-place": "Cambridge, MA",
  issued: { "date-parts": [[2018]] },
};
const web: CslItem = {
  id: "who2021",
  type: "webpage",
  title: "Health facts",
  author: [{ literal: "World Health Organization" }],
  "container-title": "WHO",
  issued: { "date-parts": [[2021, 3, 5]] },
  URL: "https://www.who.int/facts",
};
const sources = [article, book, chapter, web];
const cites = [
  { items: [{ id: "smith2020", locator: "4" }] },
  { items: [{ id: "lee2019" }, { id: "kim2018", locator: "12-14", prefix: "see" }] },
  { items: [{ id: "who2021" }], suppressAuthor: true },
];
const render = (style: Parameters<typeof renderCitations>[2]) => renderCitations(sources, cites, style);
const bib = (style: Parameters<typeof renderCitations>[2]) => Object.fromEntries(render(style).bibliography.map((e) => [e.id, e.text]));

describe("citation styles", () => {
  it("APA 7: author-date citations sorted within parentheses, reference list with italics", () => {
    const r = render("apa");
    expect(r.citations.map((c) => c.text)).toEqual(["(Smith & Jones, 2020, p. 4)", "(see Kim et al., 2018, pp. 12–14; Lee, 2019)", "(2021)"]);
    expect(r.bibliography.map((e) => e.id)).toEqual(["kim2018", "lee2019", "smith2020", "who2021"]);
    expect(bib("apa")).toEqual({
      kim2018: "Kim, S., Park, J., & Cho, M. (2018). A chapter. In E. Editor (Ed.), Big Book (pp. 10–20). MIT Press.",
      lee2019: "Lee, M. (2019). The Book of Things (2nd ed.). Penguin.",
      smith2020: "Smith, J. R., & Jones, A. (2020). Learning to read: A study. Journal of Reading, 12(3), 45–67. https://doi.org/10.1000/xyz",
      who2021: "World Health Organization. (2021, March 5). Health facts. WHO. https://www.who.int/facts",
    });
    const smith = r.bibliography.find((e) => e.id === "smith2020")!;
    expect(smith.runs.filter((x) => x.italic).map((x) => x.text)).toEqual(["Journal of Reading", "12"]);
  });

  it("MLA 9", () => {
    expect(render("mla").citations.map((c) => c.text)).toEqual(["(Smith and Jones 4)", "(Lee; see Kim et al. 12–14)", "(World Health Organization)"]);
    expect(bib("mla")).toEqual({
      kim2018: "Kim, Su, et al. “A chapter.” Big Book, edited by Eve Editor, MIT Press, 2018, pp. 10–20.",
      lee2019: "Lee, Mary. The Book of Things. 2nd ed., Penguin, 2019.",
      smith2020: "Smith, John Ronald, and Ann Jones. “Learning to read: A study.” Journal of Reading, vol. 12, no. 3, 2020, pp. 45–67, https://doi.org/10.1000/xyz.",
      who2021: "World Health Organization. “Health facts.” WHO, 5 Mar. 2021, www.who.int/facts.",
    });
  });

  it("Chicago author-date", () => {
    expect(render("chicago-author-date").citations.map((c) => c.text)).toEqual(["(Smith and Jones 2020, 4)", "(Lee 2019; see Kim, Park, and Cho 2018, 12–14)", "(2021)"]);
    expect(bib("chicago-author-date").smith2020).toBe("Smith, John Ronald, and Ann Jones. 2020. “Learning to read: A study.” Journal of Reading 12 (3): 45–67. https://doi.org/10.1000/xyz.");
    expect(bib("chicago-author-date").lee2019).toBe("Lee, Mary. 2019. The Book of Things. 2nd ed. New York: Penguin.");
  });

  it("Chicago notes: a full note the first time, a short note after", () => {
    const r = renderCitations(sources, [...cites, { items: [{ id: "smith2020", locator: "5" }] }].map((c) => ({ ...c, inNote: true })), "chicago-note");
    expect(r.citations.map((c) => c.text)).toEqual([
      "John Ronald Smith and Ann Jones, “Learning to read: A study,” Journal of Reading 12, no. 3 (2020): 4, https://doi.org/10.1000/xyz.",
      "Mary Lee, The Book of Things (New York: Penguin, 2019); see Su Kim, Ji Park, and Min Cho, “A chapter,” in Big Book, ed. Eve Editor (Cambridge, MA: MIT Press, 2018), 12–14.",
      "World Health Organization, “Health facts,” WHO, https://www.who.int/facts.",
      "Smith and Jones, “Learning to read,” 5.",
    ]);
    expect(bib("chicago-note").lee2019).toBe("Lee, Mary. The Book of Things. 2nd ed. New York: Penguin, 2019.");
  });

  it("IEEE numbers sources in order of first citation", () => {
    const r = render("ieee");
    expect(r.citations.map((c) => c.text)).toEqual(["[1, p. 4]", "[2], see [3, pp. 12–14]", "[4]"]);
    expect(r.bibliography.map((e) => `${e.number} ${e.text}`)).toEqual([
      "[1] J. R. Smith and A. Jones, “Learning to read: A study,” Journal of Reading, vol. 12, no. 3, pp. 45–67, 2020. doi: 10.1000/xyz.",
      "[2] M. Lee, The Book of Things, 2nd ed. New York: Penguin, 2019.",
      "[3] S. Kim, J. Park, and M. Cho, “A chapter,” in Big Book, pp. 10–20, Cambridge, MA: MIT Press, 2018.",
      "[4] World Health Organization, “Health facts,” WHO, Mar. 2021. [Online]. Available: https://www.who.int/facts",
    ]);
  });

  it("tells same-author, same-year works apart with 2020a / 2020b", () => {
    const other = { ...article, id: "smith2020b", title: "A later look" };
    const r = renderCitations([article, other], [{ items: [{ id: "smith2020" }] }, { items: [{ id: "smith2020b" }] }], "apa");
    expect(r.citations.map((c) => c.text)).toEqual(["(Smith & Jones, 2020b)", "(Smith & Jones, 2020a)"]);
    expect(r.bibliography.map((e) => e.text.slice(0, 32))).toEqual(["Smith, J. R., & Jones, A. (2020a", "Smith, J. R., & Jones, A. (2020b"]);
  });

  it("lists only cited sources unless asked, and reports missing ones", () => {
    const r = renderCitations(sources, [{ items: [{ id: "lee2019" }, { id: "nope" }] }], "apa");
    expect(r.bibliography.map((e) => e.id)).toEqual(["lee2019"]);
    expect(r.citations[0].missing).toEqual(["nope"]);
    expect(renderCitations(sources, [], "apa", { includeUncited: true }).bibliography).toHaveLength(4);
  });

  it("uses the title when there is no author, and n.d. without a date", () => {
    const anon: CslItem = { id: "a", type: "report", title: "Annual figures: 2024", publisher: "Office" };
    expect(renderCitations([anon], [{ items: [{ id: "a" }] }], "apa").citations[0].text).toBe("(Annual figures, n.d.)");
    expect(renderCitations([anon], [{ items: [{ id: "a" }] }], "apa").bibliography[0].text).toBe("Annual figures: 2024. (n.d.). Office.");
  });

  it("writes Pandoc citations and suggests citation keys", () => {
    expect(pandocCitation({ items: [{ id: "smith2020", locator: "4", prefix: "see" }, { id: "lee2019", label: "chapter", locator: "3" }] })).toBe("[see @smith2020, p. 4; @lee2019, chap. 3]");
    expect(pandocCitation({ items: [{ id: "smith2020" }], suppressAuthor: true })).toBe("[-@smith2020]");
    expect(suggestSourceId(article, new Set())).toBe("smith2020");
    expect(suggestSourceId(article, new Set(["smith2020"]))).toBe("smith2020a");
    expect(suggestSourceId({ title: "Ünïcode Title", type: "book" }, new Set())).toBe("unicode");
  });
});

describe("source import", () => {
  it("reads BibTeX with strings, concatenation, months, accents and braces", () => {
    const { sources: out, warnings } = parseSources(
      `@string{jr = "J. Read"}
@article{doe2001, author = {Doe, Jane and M{\\"u}ller, Hans and {Acme Corp}}, title = {{The} Title -- with \\'accents},
  journal = jr # " Review", year = 2001, month = mar, pages = {1--10}, doi = {10.1/a}}
@book{x, title="Q", author="Ludwig van Beethoven", publisher={P}, year={1999}}
@misc{bad, note = {nothing}}`,
      "bibtex",
    );
    expect(out).toEqual([
      {
        id: "doe2001",
        type: "article-journal",
        title: "The Title – with áccents",
        author: [{ family: "Doe", given: "Jane" }, { family: "Müller", given: "Hans" }, { literal: "Acme Corp" }],
        "container-title": "J. Read Review",
        issued: { "date-parts": [[2001, 3]] },
        page: "1-10",
        DOI: "10.1/a",
      },
      { id: "x", type: "book", title: "Q", author: [{ given: "Ludwig", family: "van Beethoven" }], issued: { "date-parts": [[1999]] }, publisher: "P" },
    ]);
    expect(warnings).toEqual(["@misc{bad} has no title or author; skipped."]);
  });

  it("reads RIS", () => {
    const { sources: out } = parseSources(
      ["TY  - JOUR", "AU  - Smith, John", "AU  - Doe, J.", "TI  - Ris title", "JO  - Journal", "PY  - 2010/05/02/", "VL  - 3", "SP  - 5", "EP  - 9", "DO  - 10.2/b", "ER  - ", "TY  - BOOK", "TI  - A book", "PB  - Pub", "CY  - Paris", "ER  - "].join("\n"),
      "ris",
    );
    expect(out[0]).toEqual({
      id: "ris1",
      type: "article-journal",
      title: "Ris title",
      author: [{ family: "Smith", given: "John" }, { family: "Doe", given: "J." }],
      "container-title": "Journal",
      issued: { "date-parts": [[2010, 5, 2]] },
      volume: "3",
      page: "5-9",
      DOI: "10.2/b",
    });
    expect(out[1]).toMatchObject({ id: "ris2", type: "book", publisher: "Pub", "publisher-place": "Paris" });
  });

  it("reads CSL-JSON, cleaning names, dates and numbers", () => {
    const { sources: out } = parseSources(JSON.stringify([{ id: "a", type: "book", title: "T", author: ["Jane Doe"], issued: "2001-02", volume: 3 }, { id: "b", type: "book" }]), "csl-json");
    expect(out).toEqual([{ id: "a", type: "book", title: "T", author: [{ given: "Jane", family: "Doe" }], issued: { "date-parts": [[2001, 2]] }, volume: "3" }]);
  });

  it("detects formats and explains text that is not one", () => {
    expect(detectSourceFormat("@article{a, title={x}}")).toBe("bibtex");
    expect(detectSourceFormat("TY  - JOUR\nER  - ")).toBe("ris");
    expect(detectSourceFormat('[{"id":"a"}]')).toBe("csl-json");
    expect(detectSourceFormat("hello")).toBeNull();
    expect(() => parseSources("hello", "bibtex")).toThrow(/Not BibTeX/);
    expect(() => parseSources("hello", "ris")).toThrow(/Not RIS/);
    expect(() => parseSources("hello", "csl-json")).toThrow(/Not CSL-JSON/);
  });
});
