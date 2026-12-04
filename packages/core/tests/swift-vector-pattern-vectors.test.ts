import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  VectorEditorController,
  mapVectorPaint,
  parseVectorSvg,
  rectSubpath,
  sanitizeVectorPattern,
  stripVectorSymbolArt,
  transformVectorNode,
  transformVectorPattern,
  vectorDocumentToLottie,
  vectorDocumentToSvg,
  vectorPatternCells,
  vectorPatternShapes,
  type VectorDocument,
  type VectorNode,
  type VectorPathNode,
  type VectorPattern,
} from "../src/vector/index.js";
import { conformanceValuesMatch } from "../src/tools/conformance.js";

/**
 * Test vectors the Swift pattern paints (`packages/swift`, `PixerateVector`, #568) check
 * themselves against, beyond the `patterns` conformance scenario: tiling (`vectorPatternCells`),
 * motif flattening (`vectorPatternShapes`), sanitizing, paint transforms, SVG export (as
 * `{ length, sha256 }` of the text) and import (our own `data-vector-pattern`, a foreign
 * `<pattern>` and one reached through `href`), and the Lottie first-colour fill. Computed here
 * from the TS core (the spec); a drift from the committed file fails this test (run with
 * UPDATE_SWIFT_VECTORS=1 to rewrite it after an intended change, then rerun the Swift tests).
 * Numbers compare within relative 1e-9; strings exactly; key order is not compared.
 */
const FILE = join(
  __dirname,
  "../../swift/Tests/PixerateVectorTests/Fixtures/vector-pattern-vectors.json",
);

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v ?? null));
const digest = (text: string) => ({
  length: text.length,
  sha256: createHash("sha256").update(text).digest("hex"),
});

const square = (id: string, x: number, y: number, size: number, fill: unknown, extra: Partial<VectorPathNode> = {}): VectorPathNode =>
  ({ id, type: "path", subpaths: [rectSubpath({ x, y, width: size, height: size })], fill, stroke: null, ...extra }) as VectorPathNode;

const box = { x: -2, y: -2, width: 4, height: 4 };
const P = (o: Partial<VectorPattern> = {}): VectorPattern => ({ type: "pattern", symbolId: "s", ...o });

const doc = (fill: unknown): VectorDocument => ({
  width: 40,
  height: 40,
  symbols: [{ id: "dot", name: "Dot", nodes: [square("d", -2, -2, 4, "#ff0000", { stroke: "#0000ff", strokeWidth: 1 })] }],
  nodes: [square("r", 0, 0, 10, fill, { stroke: "#000000", strokeWidth: 2 })],
});

const FOREIGN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><pattern id="dots" patternUnits="userSpaceOnUse" x="2" y="3" width="10" height="12" patternTransform="rotate(45) scale(2)"><circle cx="5" cy="5" r="3" fill="blue"/></pattern><pattern id="ref" href="#dots" patternTransform="translate(4 5)"/></defs><rect width="100" height="100" fill="url(#dots)"/><rect width="10" height="10" fill="url(#ref)"/></svg>';

function vectors() {
  const cellCases: Array<{ pattern: VectorPattern; area: { x: number; y: number; width: number; height: number } }> = [
    { pattern: P(), area: { x: 0, y: 0, width: 8, height: 4 } },
    { pattern: P({ tile: "brick", offset: 0.25 }), area: { x: 0, y: 0, width: 4, height: 4 } },
    { pattern: P({ tile: "hex" }), area: { x: 0, y: 0, width: 4, height: 3 } },
    { pattern: P({ scale: 2, angle: 30, x: 1, y: 1, spacingX: 1, width: 4 }), area: { x: 0, y: 0, width: 9, height: 7 } },
  ];
  const sanitize = [
    { type: "pattern" },
    { type: "pattern", symbolId: "s", tile: "zigzag", scale: 1000, offset: 2, angle: -90, width: -1 },
    { type: "pattern", symbolId: "s", tile: "hex", width: 1e9, spacingX: -3, x: 0, y: 2, offset: 0.5, angle: 725 },
    { type: "linear", symbolId: "s" },
  ];
  const transforms: Array<{ pattern: VectorPattern; matrix: [number, number, number, number, number, number] }> = [
    { pattern: P(), matrix: [0, 2, -2, 0, 5, 6] },
    { pattern: P({ x: 1, scale: 0.5, angle: 10 }), matrix: [2, 0, 0, 2, 0, 0] },
    { pattern: P({ angle: 90 }), matrix: [0, -1, 1, 0, 0, 0] },
  ];
  const motif: VectorNode[] = [
    square("a", 0, 0, 2, "#00ff00", { stroke: "#000000", strokeWidth: 1, opacity: 0.5 }),
    { id: "g", type: "group", transform: [1, 0, 0, 1, 10, 0], children: [square("b", 0, 0, 2, { type: "linear", stops: [{ offset: 0, color: "#0000ff", opacity: 0.25 }, { offset: 1, color: "#ff0000" }] })] } as VectorNode,
  ];
  const c = new VectorEditorController({ document: doc({ type: "pattern", symbolId: "dot", tile: "brick", spacingX: 2, angle: 30 }) });
  const svg = vectorDocumentToSvg(c.getDocument());
  const moved = transformVectorNode(c.getNode("r")!, [0, 2, -2, 0, 5, 6]) as VectorPathNode;
  const lottie = vectorDocumentToLottie(c.getDocument());
  return {
    version: 1,
    cells: cellCases.map((e) => ({ ...e, box, out: vectorPatternCells(e.pattern, box, e.area) })),
    limit: vectorPatternCells(P({ scale: 0.01 }), box, { x: 0, y: 0, width: 1000, height: 1000 }).length,
    shapes: { motif, out: vectorPatternShapes(motif).map((s) => s.color) },
    sanitize: sanitize.map((input) => ({ input, out: sanitizeVectorPattern(input) })),
    transforms: transforms.map((e) => ({ ...e, out: transformVectorPattern(e.pattern, e.matrix) })),
    mapped: mapVectorPaint(P({ x: 1, y: 2, angle: 15 }), (p) => ({ x: p.x * 3, y: p.y + 1 })),
    movedFill: (moved.fill as VectorPattern) ?? null,
    svg: digest(svg),
    roundTrip: stripVectorSymbolArt(parseVectorSvg(svg)),
    foreign: stripVectorSymbolArt(parseVectorSvg(FOREIGN)),
    foreignSvg: FOREIGN,
    lottie: { notes: lottie.notes, layers: digest(JSON.stringify(lottie.lottie)) },
  };
}

describe("Swift vector pattern test vectors", () => {
  it("match the committed fixture (the Swift tests read it)", () => {
    const now = json(vectors());
    if (process.env.UPDATE_SWIFT_VECTORS) writeFileSync(FILE, JSON.stringify(now) + "\n");
    const committed = JSON.parse(readFileSync(FILE, "utf8"));
    if (!conformanceValuesMatch(now, committed)) expect(now).toEqual(committed);
  });
});
