import { describe, it, expect } from "vitest";
import { createNavigationBypass, sameNavigationUrl } from "../src";

describe("sameNavigationUrl", () => {
  it("matches relative and absolute forms of one URL", () => {
    expect(sameNavigationUrl("/projects", "http://localhost/projects")).toBe(true);
    expect(sameNavigationUrl("https://example.com/a?b=1", "https://example.com/a?b=1")).toBe(true);
    expect(sameNavigationUrl("/projects", "/settings")).toBe(false);
    expect(sameNavigationUrl("/a?b=1", "/a?b=2")).toBe(false);
  });
});

describe("createNavigationBypass", () => {
  it("lets only the allowed URL through, once", () => {
    const bypass = createNavigationBypass();
    expect(bypass.take("/projects")).toBe(false);

    bypass.allow("/projects");
    expect(bypass.take("/settings")).toBe(false);
    expect(bypass.take(null)).toBe(false);
    expect(bypass.take("http://localhost/projects")).toBe(true);
    expect(bypass.take("/projects")).toBe(false);
  });

  it("never lets beforeunload through for an allowed in-app navigation", () => {
    const bypass = createNavigationBypass();
    bypass.allow("/projects");
    expect(bypass.takeUnload()).toBe(false);
  });

  it("lets one beforeunload through after allowUnload", () => {
    const bypass = createNavigationBypass();
    bypass.allowUnload();
    expect(bypass.take("/projects")).toBe(false);
    expect(bypass.takeUnload()).toBe(true);
    expect(bypass.takeUnload()).toBe(false);
  });

  it("ends the allowance when the navigation promise settles, resolved or rejected", async () => {
    const bypass = createNavigationBypass();
    bypass.allow("/projects");
    bypass.settle(Promise.resolve());
    await Promise.resolve();
    await Promise.resolve();
    expect(bypass.take("/projects")).toBe(false);

    bypass.allow("/projects");
    const failed = Promise.reject(new Error("aborted"));
    bypass.settle(failed);
    await failed.catch(() => {});
    await Promise.resolve();
    expect(bypass.take("/projects")).toBe(false);
  });

  it("keeps the allowance for a navigation that returns nothing, until it arrives", () => {
    const bypass = createNavigationBypass();
    bypass.allow("/projects");
    bypass.settle(undefined);
    expect(bypass.take("/projects")).toBe(true);
  });

  it("leaves a newer allowance alone when an older navigation settles", async () => {
    const bypass = createNavigationBypass();
    let finish!: () => void;
    bypass.allow("/projects");
    bypass.settle(new Promise<void>((resolve) => (finish = resolve)));
    bypass.allow("/settings");
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(bypass.take("/settings")).toBe(true);
  });

  it("clear ends both kinds of allowance", () => {
    const bypass = createNavigationBypass();
    bypass.allow("/projects");
    bypass.clear();
    expect(bypass.take("/projects")).toBe(false);
    bypass.allowUnload();
    bypass.clear();
    expect(bypass.takeUnload()).toBe(false);
  });
});
