// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, parseVideoProject, type VideoMediaClip } from "@pixerate/editor/video-editor";
import { VideoEditor, VideoSpeedUpPanel } from "../src/video-editor";

/** A 20 s screen recording on clip "rec" with clicks at 1.5, 2.5, 15 and 16.5 s (idle in between), and a colour clip "bg". */
const project = () =>
  parseVideoProject({
    version: 1,
    width: 1920,
    height: 1080,
    fps: 30,
    assets: [
      {
        id: "screen",
        kind: "video",
        src: "screen.mp4",
        duration: 20000,
        width: 1920,
        height: 1080,
        events: {
          down: [1500, 2500, 15000, 16500].map((t) => ({ t, x: 400, y: 300, button: 0 })),
          up: [1580, 2580, 15080, 16580].map((t) => ({ t, x: 400, y: 300, button: 0 })),
        },
      },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 20000 }] },
      { id: "v2", kind: "video", syncLocked: false, clips: [{ id: "bg", type: "color", color: "#000000", start: 0, duration: 20000 }] },
    ],
  });

let container: HTMLDivElement;
let root: any;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const $ = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T;
const $$ = (sel: string) => [...container.querySelectorAll(sel)];
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
async function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}
async function choose(el: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
async function click(el: HTMLElement) {
  act(() => el.click());
  await settle();
}
const rec = (c: VideoEditorController) => c.getProject().tracks[0].clips[0] as VideoMediaClip;

describe("VideoSpeedUpPanel (React)", () => {
  it("finds idle stretches, applies one, then the rest, each as one undo step", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoSpeedUpPanel controller={c} clip="rec" />));
    await settle();
    await click($("[data-find-speed-ups]"));
    expect($$("[data-speed-up]").map((li) => li.getAttribute("data-speed-up"))).toEqual(["speed1", "speed2"]);
    expect($('[data-speed-up="speed1"]').textContent).toMatch(/6× · saves 9\.6 s/);
    await click($('[data-apply-speed-up="speed1"]'));
    expect($('[role="alert"]')?.textContent ?? null).toBeNull();
    expect(rec(c).timeRemap).toBeDefined();
    const one = rec(c).duration;
    expect(one).toBeLessThan(20000 - 9000);
    // Found again on the new ramp: the first is marked applied, the second can still be applied.
    expect($('[data-speed-up="speed1"]').hasAttribute("data-applied")).toBe(true);
    expect($('[data-apply-speed-up="speed1"]')).toBeNull();
    await click($("[data-apply-all-speed-ups]"));
    expect(rec(c).duration).toBeLessThan(one - 2000);
    expect($('[aria-label="Speed-up suggestions"]')).toBeNull();
    c.undo();
    expect(rec(c).duration).toBeCloseTo(one, 6);
    c.undo();
    expect(rec(c).timeRemap).toBeUndefined();
    expect(rec(c).duration).toBe(20000);
  });

  it("uses the source, factor and min length, and says why a source cannot be used", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoSpeedUpPanel controller={c} clip="rec" />));
    await settle();
    await type($('input[aria-label="Speed-up factor"]'), "4");
    await type($('input[aria-label="Minimum length"]'), "5000");
    await click($("[data-find-speed-ups]"));
    expect($$("[data-speed-up]")).toHaveLength(1);
    expect($('[data-speed-up="speed1"]').textContent).toMatch(/4×/);
    await choose($('select[aria-label="Speed-up source"]'), "typing");
    expect($<HTMLInputElement>('input[aria-label="Speed-up factor"]').value).toBe("3");
    await click($("[data-find-speed-ups]"));
    expect($('[role="alert"]').textContent).toMatch(/no typing/);
    await choose($('select[aria-label="Speed-up source"]'), "pauses");
    await click($("[data-find-speed-ups]"));
    expect($('[role="alert"]').textContent).toMatch(/no transcript/);
  });

  it("shows in the video editor for a video clip and marks the found stretches on the timeline", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoEditor controller={c} showTranscript={false} />));
    await settle();
    expect($("[data-speed-up-section]")).toBeNull();
    act(() => c.select(["bg"]));
    await settle();
    expect($("[data-speed-up-section]")).toBeNull();
    act(() => c.select(["rec"]));
    await settle();
    expect($("[data-speed-up-section]")).not.toBeNull();
    expect($$('[data-video-highlight="rec"]')).toHaveLength(0);
    await click($("[data-find-speed-ups]"));
    const marks = $$('[data-video-highlight="rec"]') as HTMLElement[];
    expect(marks).toHaveLength(2);
    expect(marks[0].getAttribute("title")).toMatch(/speed1: 6×/);
    await click($("[data-apply-all-speed-ups]"));
    expect($$('[data-video-highlight="rec"]')).toHaveLength(0);
  });
});
