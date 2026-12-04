// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, parseVideoProject, type VideoMediaClip } from "@pixerate/editor/video-editor";
import { VideoKeystrokePanel, VideoRegionMaskPanel, VideoEditor } from "../src/video-editor";
import { videoKeystrokeTrack } from "@pixerate/editor/video-editor";

/** A 10 s screen recording on clip "rec" with pointer, click and key events (⌘⇧P, typing, ⌘Z twice), and a colour clip "bg". */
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
        duration: 10000,
        width: 1920,
        height: 1080,
        events: {
          pointer: Array.from({ length: 41 }, (_, i) => ({ t: i * 100, x: 100 + i * 20, y: 500 })),
          down: [{ t: 2000, x: 500, y: 500, button: 0 }],
          keys: [
            { t: 1000, key: "p", mods: ["meta", "shift"] },
            { t: 2000, key: "a" },
            { t: 2100, key: "b" },
            { t: 4000, key: "z", mods: ["meta"] },
            { t: 4300, key: "z", mods: ["meta"] },
          ],
          up: [{ t: 2080, x: 500, y: 500, button: 0 }],
        },
      },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 10000 }] },
      { id: "v2", kind: "video", syncLocked: false, clips: [{ id: "bg", type: "color", color: "#000000", start: 0, duration: 10000 }] },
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
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
async function choose(el: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
async function blur(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
}
async function click(el: HTMLElement) {
  act(() => el.click());
  await settle();
}
const keyTexts = (c: VideoEditorController) =>
  (videoKeystrokeTrack(c.getProject())?.clips ?? []).map((k) => (k.type === "text" ? k.text : ""));
const regions = (c: VideoEditorController) => (c.getProject().tracks.find((t) => t.id === "v1")!.clips[0] as VideoMediaClip).regions;

describe("VideoKeystrokePanel (React)", () => {
  it("generates shortcut overlays in one undo step, restyles them, and regenerates with letters", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoKeystrokePanel controller={c} clip="rec" />));
    await settle();
    expect(videoKeystrokeTrack(c.getProject())).toBeFalsy();
    // A draft style before the track exists is used by the first generation.
    await choose($<HTMLSelectElement>('select[aria-label="Keystroke position"]'), "top-right");
    await click($("[data-generate-keystrokes]"));
    expect(keyTexts(c)).toEqual(["⇧⌘P", "⌘Z ×2"]);
    expect(videoKeystrokeTrack(c.getProject())!.keystrokes).toEqual({ anchor: "top-right" });
    expect($('[role="status"]').textContent).toMatch(/2 overlays: ⇧⌘P, ⌘Z ×2/);
    await blur($<HTMLInputElement>('input[aria-label="Keystroke size"]'), "60");
    const clips = videoKeystrokeTrack(c.getProject())!.clips;
    expect(clips.every((k) => k.type === "text" && k.fontSize === 60 && k.anchor === "top-right")).toBe(true);
    await click($('input[aria-label="Show letters"]'));
    expect($("[data-generate-keystrokes]").textContent).toMatch(/Regenerate/);
    await click($("[data-generate-keystrokes]"));
    expect(keyTexts(c)).toEqual(["⇧⌘P", "A", "B", "⌘Z ×2"]);
    act(() => c.undo());
    await settle();
    expect(keyTexts(c)).toEqual(["⇧⌘P", "⌘Z ×2"]);
  });

  it("is disabled when the project is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    act(() => root.render(<VideoKeystrokePanel controller={c} clip="rec" />));
    await settle();
    expect($<HTMLButtonElement>("[data-generate-keystrokes]").disabled).toBe(true);
    expect($<HTMLInputElement>('input[aria-label="Show letters"]').disabled).toBe(true);
  });
});

describe("VideoRegionMaskPanel (React)", () => {
  it("adds, edits, switches and removes regions, each as one undo step", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoRegionMaskPanel controller={c} clip="rec" />));
    await settle();
    await click($('[data-add-region="sensitive"]'));
    expect(regions(c)).toHaveLength(1);
    const id = regions(c)![0].id;
    expect(regions(c)![0]).toMatchObject({ kind: "sensitive", from: 0, to: 3000 });
    await blur($<HTMLInputElement>(`input[aria-label="Region ${id} x"]`), "120");
    expect(regions(c)![0].bounds.x).toBe(120);
    await choose($<HTMLSelectElement>(`select[aria-label="Region ${id} style"]`), "pixelate");
    await blur($<HTMLInputElement>(`input[aria-label="Region ${id} pixel size"]`), "24");
    expect(regions(c)![0]).toMatchObject({ style: "pixelate", pixelSize: 24 });
    act(() => c.undo());
    await settle();
    expect(regions(c)![0].pixelSize).toBeUndefined();
    await choose($<HTMLSelectElement>(`select[aria-label="Region ${id} kind"]`), "highlight");
    expect(regions(c)![0].kind).toBe("highlight");
    expect(regions(c)![0].style).toBeUndefined();
    await blur($<HTMLInputElement>(`input[aria-label="Region ${id} dim"]`), "2");
    expect($('[role="alert"]').textContent).toMatch(/dim/);
    await blur($<HTMLInputElement>(`input[aria-label="Region ${id} dim"]`), "0.4");
    expect(regions(c)![0].dim).toBe(0.4);
    await click($(`button[aria-label="Remove region ${id}"]`));
    expect(regions(c)).toBeUndefined();
  });

  it("is disabled when the project is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    act(() => root.render(<VideoRegionMaskPanel controller={c} clip="rec" />));
    await settle();
    expect($<HTMLButtonElement>('[data-add-region="sensitive"]').disabled).toBe(true);
  });
});

describe("VideoEditor keystroke and region sections (React)", () => {
  it("shows keystrokes for a clip with key events and regions for any media clip", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoEditor controller={c} showTranscript={false} />));
    await settle();
    expect($("[data-keystrokes-section]")).toBeNull();
    expect($("[data-regions-section]")).toBeNull();
    act(() => c.select(["bg"]));
    await settle();
    expect($("[data-keystrokes-section]")).toBeNull();
    expect($("[data-regions-section]")).toBeNull();
    act(() => c.select(["rec"]));
    await settle();
    expect($("[data-keystrokes-section] [data-video-keystrokes]")).not.toBeNull();
    expect($("[data-regions-section] [data-video-regions]")).not.toBeNull();
  });
});
