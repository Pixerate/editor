import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "fs";
import path from "path";

const src = path.resolve(__dirname, "../src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(svelte|ts)$/.test(entry.name) ? [full] : [];
  });
}

/** `text-primary` with any variant prefix, but not `text-primary-foreground`, `text-primary-text` or `text-primary/50`. */
const PRIMARY_TEXT = /(?<![\w-])((?:[\w[\]=-]+:)*)text-primary(?![\w/-])/g;

describe("primary-colored text", () => {
  it("pairs every text-primary with text-primary-text so hosts can set a contrast-safe text color", () => {
    const unpaired: string[] = [];
    let total = 0;
    for (const file of sourceFiles(src)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(PRIMARY_TEXT)) {
        total += 1;
        const pair = `${match[0]} ${match[1]}text-primary-text`;
        if (source.slice(match.index, match.index + pair.length) !== pair) {
          const line = source.slice(0, match.index).split("\n").length;
          unpaired.push(`${path.relative(src, file)}:${line}`);
        }
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(unpaired).toEqual([]);
  });
});
